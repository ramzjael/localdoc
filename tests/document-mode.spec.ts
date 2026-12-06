import {
  createMultiBatchPdfPayload,
  createScannedPdfPayload,
  createStructuredDocxPayload,
} from './helpers/fixtures';
import { expect, selectFixtureFile, test } from './helpers/guards';

async function readStreamToString(stream: NodeJS.ReadableStream | null): Promise<string> {
  if (!stream) return '';
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  }
  return Buffer.concat(chunks).toString('utf8');
}

test.describe('Document Mode (PDF and DOCX)', () => {
  test('reconstructs multi-batch PDF to clean GFM Markdown with virtualized preview, token savings, copy, and download', async ({
    page,
  }) => {
    await page.goto('/');

    const pdfPayload = createMultiBatchPdfPayload('quarterly-report.pdf');
    await selectFixtureFile(page, pdfPayload);

    await expect(page.getByText('Document Mode')).toBeVisible();
    await expect(page.getByText('quarterly-report.pdf')).toBeVisible();

    // Wait for extraction to finish and token metrics to render
    const tokenRegion = page.getByRole('region', { name: 'Token metrics' });
    await expect(tokenRegion).toBeVisible();
    await expect(tokenRegion).toContainText('cl100k_base');

    // Verify positive BPE token savings from stripping 20 repeated headers & footers
    const savingsBadge = tokenRegion.locator('span', { hasText: /%$/ });
    const savingsText = (await savingsBadge.textContent()) ?? '0%';
    const savingsValue = Number.parseFloat(savingsText.replace('%', ''));
    expect(savingsValue).toBeGreaterThan(0);

    // Verify left-hand PDF canvas preview rendered page 1 while keeping distant page 20 unallocated
    await expect
      .poll(async () => {
        return page.locator('canvas').first().evaluate((c: HTMLCanvasElement) => c.width);
      })
      .toBeGreaterThan(0);

    const lastCanvasWidth = await page
      .locator('canvas')
      .nth(19)
      .evaluate((c: HTMLCanvasElement) => c.width);
    expect(lastCanvasWidth).toBe(0);

    // Verify Clean Markdown source content
    const copyButton = page.getByRole('button', { name: 'Copy Markdown' });
    await copyButton.click();
    await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();

    const copiedMarkdown = await page.evaluate(() => navigator.clipboard.readText());
    expect(copiedMarkdown).toContain('# Quarterly Operations Report');
    expect(copiedMarkdown).toContain('## Regional Breakdown');
    expect(copiedMarkdown).toContain('| Region | Orders | Revenue |');
    expect(copiedMarkdown).toContain('| North | 120 | 48000 |');
    expect(copiedMarkdown).toContain('| West | 140 | 56000 |');
    expect(copiedMarkdown).toContain('- Zero external network requests');
    expect(copiedMarkdown).toContain('## Section 20 Summary');
    // Repeated running header and page numbers must be stripped
    expect(copiedMarkdown).not.toContain('ACME INTERNAL AUDIT REPORT');
    expect(copiedMarkdown).not.toContain('Page 1 of 20');

    // Toggle to rendered Preview mode and verify semantic HTML structure
    await page
      .getByRole('group', { name: 'Markdown view mode' })
      .getByRole('button', { name: 'Preview' })
      .click();

    const previewPane = page.locator('.markdown-preview');
    await expect(previewPane.locator('h1')).toContainText('Quarterly Operations Report');
    await expect(previewPane.locator('table')).toBeVisible();
    await expect(previewPane.locator('ul li').first()).toContainText(
      'Zero external network requests',
    );

    // Verify Download .md produces exact reconstructed Markdown
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download .md' }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('quarterly-report.md');
    const downloadedText = await readStreamToString(await download.createReadStream());
    expect(downloadedText).toBe(copiedMarkdown);
  });

  test('detects PDFs without a text layer and displays scanned warning cleanly', async ({
    page,
  }) => {
    await page.goto('/');

    await selectFixtureFile(page, createScannedPdfPayload('scanned-invoice.pdf'));

    await expect(
      page.getByRole('status').filter({ hasText: 'This PDF has no text layer' }),
    ).toBeVisible();
  });

  test('converts DOCX to sanitized preview and clean GFM Markdown with token stats and export', async ({
    page,
  }) => {
    await page.goto('/');

    await selectFixtureFile(page, createStructuredDocxPayload('architecture-notes.docx'));

    await expect(page.getByText('Document Mode')).toBeVisible();
    await expect(page.getByText('architecture-notes.docx')).toBeVisible();

    // Left pane: sanitized HTML preview
    const docxPreview = page.getByRole('article', { name: 'DOCX document preview' });
    await expect(docxPreview).toBeVisible();
    await expect(docxPreview.locator('h1')).toHaveText('LocalDoc Security Architecture');
    await expect(docxPreview.locator('strong').first()).toHaveText('strictly local');
    await expect(docxPreview.locator('em').first()).toHaveText('zero telemetry');
    await expect(docxPreview.locator('ul li')).toHaveCount(2);
    await expect(docxPreview.locator('.md-table-wrap table')).toBeVisible();

    const previewLink = docxPreview.locator('a', { hasText: 'privacy guide' });
    await expect(previewLink).toHaveAttribute('href', 'https://example.org/privacy');
    await expect(previewLink).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(previewLink).toHaveAttribute('target', '_blank');

    // Right pane: token metrics + Clean Markdown
    await expect(page.getByRole('region', { name: 'Token metrics' })).toContainText('cl100k_base');

    await page.getByRole('button', { name: 'Copy Markdown' }).click();
    await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();

    const markdown = await page.evaluate(() => navigator.clipboard.readText());
    expect(markdown).toContain('# LocalDoc Security Architecture');
    expect(markdown).toContain('**strictly local**');
    expect(markdown).toContain('*zero telemetry*');
    expect(markdown).toContain('[privacy guide](https://example.org/privacy)');
    expect(markdown).toContain('## Core Guarantees');
    expect(markdown).toContain('- Isolated Web Workers');
    expect(markdown).toContain('| Format | Engine |');
    expect(markdown).toContain('| PDF | pdfjs-dist |');
    expect(markdown).toContain('| Datasets | DuckDB-WASM |');

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download .md' }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('architecture-notes.md');
    const downloadedText = await readStreamToString(await download.createReadStream());
    expect(downloadedText).toBe(markdown);
  });
});
