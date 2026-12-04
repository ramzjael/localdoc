/// <reference lib="webworker" />
import './installWorkerImmediate';
import { convertDocxBufferToMarkdown } from '../parsers/docx';
import { computeTokenStats } from '../utils/tokens';
import type { DocxWorkerRequest, DocxWorkerResponse } from './protocol';

const ctx = self as DedicatedWorkerGlobalScope;
let cancelled = false;
let currentRunId = 0;

function post(message: DocxWorkerResponse): void {
  ctx.postMessage(message);
}

function formatDocxError(error: unknown): string {
  if (error instanceof Error) {
    if (/central directory|zip file/i.test(error.message)) {
      return 'Invalid or corrupted .docx archive';
    }
    return error.message;
  }
  return 'Failed to read the DOCX file';
}

async function extractDocx(
  request: Extract<DocxWorkerRequest, { type: 'open' }>,
  runId: number,
): Promise<void> {
  cancelled = false;
  post({ type: 'progress', stage: 'extracting' });

  const { html, markdown, rawText, messages } = await convertDocxBufferToMarkdown(request.buffer);

  // Yield so a pending `cancel` message can be processed before BPE tokenization.
  await new Promise<void>((resolve) => setTimeout(resolve, 0));

  if (cancelled || runId !== currentRunId) {
    post({ type: 'cancelled' });
    return;
  }

  post({ type: 'progress', stage: 'counting' });

  const hasMarkdown = markdown.trim().length > 0;
  const hasContent = hasMarkdown || html.trim().length > 0;
  const tokenStats = hasMarkdown
    ? computeTokenStats(rawText, markdown)
    : computeTokenStats('', '');

  if (cancelled || runId !== currentRunId) {
    post({ type: 'cancelled' });
    return;
  }

  post({
    type: 'result',
    html,
    markdown,
    hasContent,
    tokenStats,
    warnings: messages.map((m) => m.message),
  });
}

ctx.onmessage = (event: MessageEvent<DocxWorkerRequest>) => {
  const request = event.data;
  if (request.type === 'cancel') {
    cancelled = true;
    return;
  }

  const runId = ++currentRunId;
  extractDocx(request, runId).catch((error: unknown) => {
    if (cancelled || runId !== currentRunId) return;
    post({
      type: 'error',
      message: formatDocxError(error),
    });
  });
};
