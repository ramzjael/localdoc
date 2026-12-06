import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { convertDocxBufferToMarkdown } from '../src/parsers/docx/index.ts';
import { reconstructPdfDocument } from '../src/parsers/pdf/index.ts';
import type { TokenStats } from '../src/parsers/types.ts';
import type { DocumentFormat } from '../src/utils/fileType.ts';
import { computeTokenStats } from '../src/utils/tokens.ts';
import { PDF_BATCH_SIZE } from '../src/workers/protocol.ts';

/** Outcome of converting one document with the shared LocalDoc engine. */
export interface CliConversionResult {
  format: DocumentFormat;
  markdown: string;
  /** False when the document contains no extractable text (e.g. scanned PDF). */
  hasContent: boolean;
  tokenStats: TokenStats;
  /** PDF only: total pages and pages that have a text layer. */
  pages: { total: number; withText: number } | null;
  /** Non-fatal conversion warnings (e.g. unsupported DOCX styles reported by mammoth). */
  warnings: string[];
}

/** Conversion failure with a user-facing, English message (mapped to exit code 1). */
export class CliConversionError extends Error {
  override readonly name = 'CliConversionError';
}

function toForwardSlashDir(dirPath: string): string {
  return `${dirPath.replace(/\\/g, '/')}/`;
}

/** Absolute local folders of the pdf.js runtime data shipped inside node_modules/pdfjs-dist. */
function resolvePdfjsDataDirs(): { cMapUrl: string; standardFontDataUrl: string; wasmUrl: string } {
  const require = createRequire(import.meta.url);
  const root = dirname(require.resolve('pdfjs-dist/package.json'));
  // pdf.js requires a trailing '/'; in Node.js these paths are read via fs, never fetched.
  return {
    cMapUrl: toForwardSlashDir(join(root, 'cmaps')),
    standardFontDataUrl: toForwardSlashDir(join(root, 'standard_fonts')),
    wasmUrl: toForwardSlashDir(join(root, 'wasm')),
  };
}

function describePdfError(error: unknown): string {
  const name = error instanceof Error ? error.name : '';
  if (name === 'PasswordException') {
    return 'The PDF is password-protected. Decrypt it first; LocalDoc does not handle passwords.';
  }
  if (name === 'InvalidPDFException') {
    return 'The file is not a valid PDF or it is corrupted.';
  }
  const detail = error instanceof Error ? error.message : String(error);
  return `Failed to read the PDF: ${detail}`;
}

/** pdf.js import-time warnings about canvas polyfills that only matter for rendering. */
const RENDER_ONLY_WARNING = /^Warning: Cannot (?:load "@napi-rs\/canvas"|polyfill `(?:DOMMatrix|Path2D)`)/;

type PdfjsLegacyModule = typeof import('pdfjs-dist/legacy/build/pdf.mjs');

let pdfjsRuntimePromise: Promise<PdfjsLegacyModule> | null = null;

/**
 * Loads the pdf.js legacy (Node.js) build lazily once per process. Text extraction never renders,
 * so warnings about the optional `@napi-rs/canvas` package (absent or blocked) are dropped; any
 * other pdf.js output still reaches the (stderr-routed) console.
 */
function getPdfjsRuntime(): Promise<PdfjsLegacyModule> {
  if (!pdfjsRuntimePromise) {
    pdfjsRuntimePromise = (async () => {
      const originalWarn = console.warn;
      const originalLog = console.log;
      const filtered =
        (forward: (...args: unknown[]) => void) =>
        (...args: unknown[]): void => {
          const first = args[0];
          if (typeof first === 'string' && RENDER_ONLY_WARNING.test(first)) return;
          forward(...args);
        };
      console.warn = filtered(originalWarn);
      console.log = filtered(originalLog);
      try {
        const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
        const pdfjsWorker = await import('pdfjs-dist/legacy/build/pdf.worker.mjs');
        // Run the pdf.js parser in-process from the local package (no worker URL, no fetch).
        (globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = pdfjsWorker;
        return pdfjs;
      } finally {
        console.warn = originalWarn;
        console.log = originalLog;
      }
    })();
  }
  return pdfjsRuntimePromise;
}

async function convertPdf(data: Uint8Array): Promise<CliConversionResult> {
  // Lazy import: pdf.js is only loaded for PDFs, and only after the CLI has routed console
  // output to stderr (pdf.js prints warnings through the console while it initializes).
  const pdfjs = await getPdfjsRuntime();

  const loadingTask = pdfjs.getDocument({
    data,
    ...resolvePdfjsDataDirs(),
    disableFontFace: true,
    useWorkerFetch: false,
    verbosity: pdfjs.VerbosityLevel.ERRORS,
  });

  try {
    let pdf: Awaited<typeof loadingTask.promise>;
    try {
      pdf = await loadingTask.promise;
    } catch (error: unknown) {
      throw new CliConversionError(describePdfError(error));
    }

    const outcome = await reconstructPdfDocument(pdf, { batchSize: PDF_BATCH_SIZE });
    if (outcome.status !== 'done') {
      throw new CliConversionError('PDF extraction was cancelled unexpectedly.');
    }

    const { markdown, rawText, pagesWithText } = outcome.result;
    const hasContent = pagesWithText > 0;
    return {
      format: 'pdf',
      markdown: hasContent ? markdown : '',
      hasContent,
      tokenStats: hasContent ? computeTokenStats(rawText, markdown) : computeTokenStats('', ''),
      pages: { total: outcome.numPages, withText: pagesWithText },
      warnings: [],
    };
  } finally {
    await loadingTask.destroy().catch(() => undefined);
  }
}

async function convertDocx(buffer: ArrayBuffer): Promise<CliConversionResult> {
  let converted: Awaited<ReturnType<typeof convertDocxBufferToMarkdown>>;
  try {
    converted = await convertDocxBufferToMarkdown(buffer);
  } catch (error: unknown) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new CliConversionError(
      `Failed to read the DOCX file (it may be corrupted or not a Word document): ${detail}`,
    );
  }

  const { markdown, rawText, messages } = converted;
  const hasContent = markdown.trim().length > 0;
  return {
    format: 'docx',
    markdown,
    hasContent,
    tokenStats: hasContent ? computeTokenStats(rawText, markdown) : computeTokenStats('', ''),
    pages: null,
    warnings: messages.map((m) => `${m.type}: ${m.message}`),
  };
}

/**
 * Converts a PDF or DOCX file (already read into memory) to Markdown using exactly the same
 * pure engine (`src/parsers/`) and token counter (`src/utils/tokens.ts`) as the web app.
 */
export async function convertDocument(
  format: DocumentFormat,
  buffer: ArrayBuffer,
): Promise<CliConversionResult> {
  switch (format) {
    case 'pdf':
      return convertPdf(new Uint8Array(buffer));
    case 'docx':
      return convertDocx(buffer);
  }
}
