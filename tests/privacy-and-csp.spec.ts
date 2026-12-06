import {
  createInventoryParquetPayload,
  createMultiBatchPdfPayload,
  createSalesCsvPayload,
  createStructuredDocxPayload,
} from './helpers/fixtures';
import { expect, selectFixtureFile, test } from './helpers/guards';

test.describe('Privacy, offline operation, and strict CSP', () => {
  test('enforces strict production CSP meta directives and permanent offline indicator', async ({
    page,
  }) => {
    await page.goto('/');

    await expect(page.getByRole('status').filter({ hasText: '100% Local · Offline' })).toBeVisible();

    const cspContent = await page
      .locator('meta[http-equiv="Content-Security-Policy"]')
      .getAttribute('content');

    expect(cspContent).toBeTruthy();
    expect(cspContent).toContain("default-src 'self'");
    expect(cspContent).toContain("connect-src 'self'");
    expect(cspContent).toContain("style-src 'self'");
    expect(cspContent).toContain("script-src 'self' 'wasm-unsafe-eval'");
    expect(cspContent).toContain("worker-src 'self' blob:");
    expect(cspContent).toContain("object-src 'none'");
    expect(cspContent).toContain("form-action 'none'");
    expect(cspContent).not.toContain('unsafe-inline');
    expect(cspContent).not.toContain('https:');
  });

  test('makes zero external network requests across PDF, DOCX, CSV, and Parquet workflows', async ({
    page,
    runtimeMonitor,
  }) => {
    await page.goto('/');

    await selectFixtureFile(page, createMultiBatchPdfPayload());
    await expect(page.getByText('Quarterly Operations Report')).toBeVisible();

    await selectFixtureFile(page, createStructuredDocxPayload());
    await expect(page.getByRole('article', { name: 'DOCX document preview' })).toContainText(
      'LocalDoc Security Architecture',
    );

    await selectFixtureFile(page, createSalesCsvPayload());
    await expect(page.getByText('60 rows', { exact: true })).toBeVisible();

    await selectFixtureFile(page, createInventoryParquetPayload());
    await expect(page.getByText('SKU-101').first()).toBeVisible();

    expect(runtimeMonitor.allHttpRequests.length).toBeGreaterThan(0);
    for (const url of runtimeMonitor.allHttpRequests) {
      const parsed = new URL(url);
      expect(['127.0.0.1', 'localhost']).toContain(parsed.hostname);
      expect(parsed.protocol).toBe('http:');
    }
    await runtimeMonitor.assertClean();
  });

  test('executes SQL queries, pagination, and Markdown export with browser network completely disconnected', async ({
    context,
    page,
  }) => {
    await page.goto('/');

    await selectFixtureFile(page, createSalesCsvPayload('offline-sales.csv'));
    await expect(page.getByText('60 rows', { exact: true })).toBeVisible();

    // Emulate complete network blackout (even loopback fetches disabled) once loaded
    await context.setOffline(true);
    try {
      const leftPane = page.locator('main > section').first();
      await leftPane.getByRole('button', { name: 'Next' }).click();
      await expect(leftPane.getByText('Rows 51–60 of 60')).toBeVisible();

      await page
        .getByLabel(/SQL query on/)
        .fill('SELECT region, SUM(revenue) AS rev FROM data GROUP BY region ORDER BY region;');
      await page.getByRole('button', { name: 'Run SQL' }).click();
      await expect(page.getByText(/4 rows in \d+ ms/)).toBeVisible();

      const rightPane = page.locator('main > section').nth(1);
      await rightPane.getByRole('button', { name: 'Copy as Markdown table' }).click();
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      expect(copied).toContain('| East | 1500 |');
    } finally {
      await context.setOffline(false);
    }
  });
});
