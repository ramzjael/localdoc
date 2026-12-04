/** Derives a clean `.md` filename from the user's original document filename. */
export function toMarkdownFilename(originalName: string): string {
  const trimmed = originalName.trim() || 'document';
  const base = trimmed.replace(/\.[^./\\]+$/, '');
  return `${base || 'document'}.md`;
}

/** Copies plain text to the system clipboard. Returns true on success. */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Triggers a local browser download of the Markdown string as a UTF-8 `.md` file. */
export function downloadMarkdownFile(markdown: string, originalFileName: string): void {
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = toMarkdownFilename(originalFileName);
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // Revoke on next tick so Safari/Firefox finish initiating the local blob save.
  setTimeout(() => URL.revokeObjectURL(url), 100);
}
