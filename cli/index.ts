/**
 * LocalDoc CLI entry point: `localdoc <file.pdf|file.docx> [-o output.md] [--stats]`.
 *
 * Reuses the browser's pure conversion engine (`src/parsers/`) so CLI and web app produce the
 * same Markdown. Fully offline: it only reads the input file and local package data from disk.
 * stdout carries nothing but the Markdown (or --help/--version text); everything else goes to
 * stderr so agents and shell pipelines can consume stdout safely.
 */
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { version as packageVersion } from '../package.json';
import { detectFileKind, type DocumentFormat } from '../src/utils/fileType.ts';
import { formatSavingsPercent } from '../src/utils/tokenFormat.ts';
import {
  CliUsageError,
  EXIT_CODES,
  HELP_TEXT,
  parseCliArgs,
  type ExitCode,
} from './args.ts';
import { CliConversionError, convertDocument, type CliConversionResult } from './convert.ts';

const PROGRAM = 'localdoc';
const numberFormat = new Intl.NumberFormat('en-US');

/** Route every console.log/info/debug/warn call (e.g. third-party warnings) to stderr. */
function keepStdoutClean(): void {
  const toStderr = (...args: unknown[]): void => {
    console.error(...args);
  };
  console.log = toStderr;
  console.info = toStderr;
  console.debug = toStderr;
  console.warn = toStderr;
}

function printError(message: string): void {
  process.stderr.write(`${PROGRAM}: error: ${message}\n`);
}

function printWarning(message: string): void {
  process.stderr.write(`${PROGRAM}: warning: ${message}\n`);
}

function writeToStdout(text: string): Promise<void> {
  return new Promise((resolveWrite, rejectWrite) => {
    process.stdout.write(text, (error) => {
      if (error) rejectWrite(error);
      else resolveWrite();
    });
  });
}

class InputError extends Error {
  override readonly name = 'InputError';
}

async function resolveInputFormat(inputPath: string): Promise<DocumentFormat> {
  let info: Awaited<ReturnType<typeof stat>>;
  try {
    info = await stat(inputPath);
  } catch {
    throw new InputError(`Input file not found: ${inputPath}`);
  }
  if (!info.isFile()) {
    throw new InputError(`Input path is not a regular file: ${inputPath}`);
  }

  const kind = detectFileKind({ name: basename(inputPath) });
  switch (kind) {
    case 'pdf':
    case 'docx':
      return kind;
    case 'legacy-doc':
      throw new InputError(
        'Legacy Word .doc files are not supported. Save the document as .docx and try again.',
      );
    case 'data':
      throw new InputError(
        'CSV, JSON and Parquet files are supported only in the web app (Data Mode). ' +
          'The CLI converts .pdf and .docx documents.',
      );
    case 'unsupported':
      throw new InputError(
        `Unsupported file type: ${basename(inputPath)}. Supported extensions: .pdf, .docx`,
      );
  }
}

function formatStats(fileName: string, result: CliConversionResult): string {
  const { tokenStats, pages } = result;
  const formatLabel =
    result.format === 'pdf' && pages
      ? `PDF (${pages.total} ${pages.total === 1 ? 'page' : 'pages'}, ${pages.withText} with text)`
      : 'DOCX';
  const rows: Array<[string, string]> = [
    ['format', formatLabel],
    ['encoding', tokenStats.encoding],
    ['raw tokens', numberFormat.format(tokenStats.tokensRaw)],
    ['clean tokens', numberFormat.format(tokenStats.tokensClean)],
    ['savings', formatSavingsPercent(tokenStats.savingsPercent)],
  ];
  const width = Math.max(...rows.map(([label]) => label.length));
  const lines = rows.map(([label, value]) => `  ${label.padEnd(width)}  ${value}`);
  return `${PROGRAM} stats: ${fileName}\n${lines.join('\n')}\n`;
}

async function run(argv: readonly string[]): Promise<ExitCode> {
  let command: ReturnType<typeof parseCliArgs>;
  try {
    command = parseCliArgs(argv);
  } catch (error: unknown) {
    if (error instanceof CliUsageError) {
      printError(error.message);
      process.stderr.write(`Run '${PROGRAM} --help' for usage.\n`);
      return EXIT_CODES.usageError;
    }
    throw error;
  }

  if (command.kind === 'help') {
    await writeToStdout(HELP_TEXT);
    return EXIT_CODES.ok;
  }
  if (command.kind === 'version') {
    await writeToStdout(`${packageVersion}\n`);
    return EXIT_CODES.ok;
  }

  const inputPath = resolve(command.input);
  const outputPath = command.output === null ? null : resolve(command.output);

  let format: DocumentFormat;
  try {
    format = await resolveInputFormat(inputPath);
    if (outputPath !== null && outputPath === inputPath) {
      throw new InputError('Output path must differ from the input file.');
    }
  } catch (error: unknown) {
    if (error instanceof InputError) {
      printError(error.message);
      return EXIT_CODES.usageError;
    }
    throw error;
  }

  let result: CliConversionResult;
  try {
    const fileBytes = await readFile(inputPath);
    // Own, exactly-sized ArrayBuffer (Node may slice small reads from a shared pool).
    const buffer = new Uint8Array(fileBytes).buffer;
    result = await convertDocument(format, buffer);
  } catch (error: unknown) {
    const message =
      error instanceof CliConversionError
        ? error.message
        : `Unexpected failure while converting ${basename(inputPath)}: ${
            error instanceof Error ? error.message : String(error)
          }`;
    printError(message);
    return EXIT_CODES.conversionError;
  }

  for (const warning of result.warnings) {
    printWarning(warning);
  }

  const fileName = basename(inputPath);

  if (!result.hasContent) {
    printError(
      format === 'pdf'
        ? `No text layer found in ${fileName} (scanned or image-only PDF?). OCR is not supported.`
        : `No extractable text found in ${fileName}.`,
    );
    if (command.stats) process.stderr.write(formatStats(fileName, result));
    return EXIT_CODES.noText;
  }

  const markdownOutput = `${result.markdown}\n`;
  if (outputPath === null) {
    await writeToStdout(markdownOutput);
  } else {
    try {
      await mkdir(dirname(outputPath), { recursive: true });
      await writeFile(outputPath, markdownOutput, 'utf8');
    } catch (error: unknown) {
      printError(
        `Could not write ${outputPath}: ${error instanceof Error ? error.message : String(error)}`,
      );
      return EXIT_CODES.conversionError;
    }
    process.stderr.write(`${PROGRAM}: wrote ${outputPath}\n`);
  }

  if (command.stats) {
    process.stderr.write(formatStats(fileName, result));
  }

  return EXIT_CODES.ok;
}

async function main(): Promise<void> {
  keepStdoutClean();

  // A closed downstream pipe (e.g. `localdoc file.pdf | head`) is not an error.
  process.stdout.on('error', (error: NodeJS.ErrnoException) => {
    if (error.code === 'EPIPE') process.exit(EXIT_CODES.ok);
    printError(`stdout: ${error.message}`);
    process.exit(EXIT_CODES.conversionError);
  });

  try {
    process.exitCode = await run(process.argv.slice(2));
  } catch (error: unknown) {
    printError(error instanceof Error ? error.message : String(error));
    process.exitCode = EXIT_CODES.conversionError;
  }
}

void main();
