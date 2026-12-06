import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  createEventsJsonPayload,
  createInventoryParquetPayload,
  createMultiBatchPdfPayload,
  createSalesCsvPayload,
  createStructuredDocxPayload,
} from './helpers/fixtures';
import { expect, selectFixtureFile, test } from './helpers/guards';

function snapshotDirectoryHashes(dirPath: string): Record<string, string> {
  const snapshot: Record<string, string> = {};
  for (const entry of readdirSync(dirPath).sort()) {
    const fullPath = join(dirPath, entry);
    const stat = statSync(fullPath);
    if (stat.isFile()) {
      const digest = createHash('sha256').update(readFileSync(fullPath)).digest('hex');
      snapshot[entry] = digest;
    }
  }
  return snapshot;
}

test.describe('Rapid file switching, worker cleanup, memory bounds, and corpus integrity', () => {
  test('handles rapid consecutive cross-mode file switches without race errors or stale state', async ({
    page,
    runtimeMonitor,
  }) => {
    await page.goto('/');

    const burstSequence = [
      createMultiBatchPdfPayload('burst-1.pdf'),
      createSalesCsvPayload('burst-2.csv'),
      createStructuredDocxPayload('burst-3.docx'),
      createEventsJsonPayload('burst-4.json'),
      createMultiBatchPdfPayload('burst-5.pdf'),
      createInventoryParquetPayload('burst-6.parquet'),
      createStructuredDocxPayload('final-target.docx'),
    ];

    // Rapidly replace the active file while previous workers/queries are still mid-flight
    for (const item of burstSequence) {
      await selectFixtureFile(page, item);
      await page.waitForTimeout(20);
    }

    // Final UI state must settle cleanly on `final-target.docx` with zero stale PDF/SQL UI
    await expect(page.getByText('Document Mode')).toBeVisible();
    await expect(page.getByText('final-target.docx')).toBeVisible();
    await expect(page.getByRole('article', { name: 'DOCX document preview' })).toContainText(
      'LocalDoc Security Architecture',
    );
    await expect(page.getByRole('region', { name: 'Token metrics' })).toContainText('cl100k_base');
    await expect(page.getByText('burst-6.parquet')).toHaveCount(0);

    await runtimeMonitor.assertClean();
  });

  test('terminates idle document and DuckDB Web Workers and keeps JS heap bounded across cycles', async ({
    context,
    page,
    runtimeMonitor,
  }) => {
    await page.goto('/');
    expect(page.workers()).toHaveLength(0);

    const cdp = await context.newCDPSession(page);
    await cdp.send('Performance.enable');

    const getJsHeapUsedBytes = async (): Promise<number> => {
      const { metrics } = await cdp.send('Performance.getMetrics');
      const entry = metrics.find((m) => m.name === 'JSHeapUsedSize');
      return entry?.value ?? 0;
    };

    const baselineHeap = await getJsHeapUsedBytes();

    for (let cycle = 1; cycle <= 3; cycle++) {
      // 1. PDF cycle: extraction worker terminates on completion; preview worker terminates on remove
      await selectFixtureFile(page, createMultiBatchPdfPayload(`cycle-${cycle}.pdf`));
      await expect(page.getByRole('region', { name: 'Token metrics' })).toBeVisible();
      // Only PdfPreview's 1 lazy render worker should remain once extraction is done
      await expect.poll(() => page.workers().length).toBeLessThanOrEqual(1);

      // 2. DOCX cycle: extraction worker terminates immediately after producing Markdown + preview
      await selectFixtureFile(page, createStructuredDocxPayload(`cycle-${cycle}.docx`));
      await expect(page.getByRole('article', { name: 'DOCX document preview' })).toBeVisible();
      await expect.poll(() => page.workers().length).toBe(0);

      // 3. Data Mode cycle: CSV -> JSON -> Parquet reuses a single DuckDB worker
      await selectFixtureFile(page, createSalesCsvPayload(`cycle-${cycle}.csv`));
      await expect(page.getByText('60 rows', { exact: true })).toBeVisible();
      expect(page.workers().length).toBe(1);

      await selectFixtureFile(page, createInventoryParquetPayload(`cycle-${cycle}.parquet`));
      await expect(page.getByText('4 rows', { exact: true })).toBeVisible();
      expect(page.workers().length).toBe(1);

      // 4. Removing file releases dataset and terminates idle DuckDB worker back to 0 workers
      await page.getByRole('button', { name: 'Remove file' }).click();
      await expect(page.getByText('Drop a file here')).toBeVisible();
      await expect.poll(() => page.workers().length, { timeout: 5_000 }).toBe(0);
    }

    const finalHeap = await getJsHeapUsedBytes();
    const heapGrowthMb = (finalHeap - baselineHeap) / (1024 * 1024);
    // Across 3 full PDF + DOCX + CSV + Parquet cycles, retained JS heap growth must remain well bounded
    expect(heapGrowthMb).toBeLessThan(64);

    await runtimeMonitor.assertClean();
  });

  test('keeps corpus/ strictly read-only and intact', async ({ page }) => {
    const corpusDir = resolve(process.cwd(), 'corpus');
    const beforeSnapshot = snapshotDirectoryHashes(corpusDir);

    await page.goto('/');

    const supportedCorpusFiles = Object.keys(beforeSnapshot).filter((name) =>
      /\.(?:pdf|docx|csv|tsv|json|jsonl|ndjson|parquet)$/i.test(name),
    );

    // If evaluation files are present in corpus/, verify read-only loading without mutating them
    for (const fileName of supportedCorpusFiles) {
      await page.locator('input[type="file"]').setInputFiles(join(corpusDir, fileName));
      await expect(page.getByText(fileName).first()).toBeVisible();
      await page.getByRole('button', { name: 'Remove file' }).click();
    }

    const afterSnapshot = snapshotDirectoryHashes(corpusDir);
    expect(afterSnapshot).toEqual(beforeSnapshot);
  });
});
