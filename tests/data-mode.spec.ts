import {
  createEventsJsonPayload,
  createInventoryParquetPayload,
  createSalesCsvPayload,
} from './helpers/fixtures';
import { expect, selectFixtureFile, test } from './helpers/guards';

test.describe('Data Mode with DuckDB-WASM (CSV, JSON, and Parquet)', () => {
  test('loads CSV dataset, paginates rows, shows column stats, executes SQL GROUP BY, and copies GFM Markdown table', async ({
    page,
  }) => {
    await page.goto('/');

    await selectFixtureFile(page, createSalesCsvPayload('regional-sales.csv'));

    await expect(page.getByText('Data Mode · DuckDB-WASM')).toBeVisible();
    await expect(page.getByText('regional-sales.csv')).toBeVisible();
    await expect(page.getByText('60 rows', { exact: true })).toBeVisible();
    await expect(page.getByText('6 columns', { exact: true })).toBeVisible();
    await expect(page.getByText('table: data')).toBeVisible();

    // Left pane pagination: 60 rows across 2 pages of 50
    const leftPane = page.locator('main > section').first();
    await expect(leftPane.getByText('Rows 1–50 of 60')).toBeVisible();
    await leftPane.getByRole('button', { name: 'Next' }).click();
    await expect(leftPane.getByText('Rows 51–60 of 60')).toBeVisible();

    // Switch to Column Stats tab and verify NULL count on `coupon` (20 nulls / 33.3%)
    await leftPane.getByRole('tab', { name: 'Column Stats (6)' }).click();
    const couponStatRow = leftPane.locator('tr', { hasText: 'coupon' });
    await expect(couponStatRow).toContainText('20');
    await expect(couponStatRow).toContainText('33.3%');

    // Run analytical GROUP BY SQL query in the right-hand SQL Console
    const sqlEditor = page.getByLabel(/SQL query on/);
    await sqlEditor.fill(
      'SELECT region, COUNT(*) AS orders, SUM(units) AS total_units, SUM(revenue) AS total_revenue FROM data GROUP BY region ORDER BY region;',
    );
    await page.getByRole('button', { name: 'Run SQL' }).click();

    const rightPane = page.locator('main > section').nth(1);
    await expect(rightPane.getByText(/4 rows in \d+ ms/)).toBeVisible();

    // Switch result view to Markdown and verify formatted GFM table + BPE token badge
    await rightPane
      .getByRole('group', { name: 'Result display mode' })
      .getByRole('button', { name: 'Markdown' })
      .click();

    await expect(rightPane.getByText(/\d+ tokens/)).toBeVisible();

    await rightPane.getByRole('button', { name: 'Copy as Markdown table' }).click();
    await expect(rightPane.getByRole('button', { name: 'Copied' })).toBeVisible();

    const copiedTable = await page.evaluate(() => navigator.clipboard.readText());
    expect(copiedTable).toContain('| region | orders | total_units | total_revenue |');
    expect(copiedTable).toContain('| East | 15 | 150 | 1500 |');
    expect(copiedTable).toContain('| North | 15 | 300 | 3000 |');
    expect(copiedTable).toContain('| South | 15 | 450 | 4500 |');
    expect(copiedTable).toContain('| West | 15 | 600 | 6000 |');

    // Verify read-only SQL guard rejects mutating SQL gracefully without crashing the worker
    await sqlEditor.fill('DROP TABLE data;');
    await page.getByRole('button', { name: 'Run SQL' }).click();
    await expect(rightPane.getByRole('alert')).toContainText(/read-only|SELECT/i);

    // Table `data` remains intact after rejected mutating statement
    await rightPane
      .getByRole('group', { name: 'Result display mode' })
      .getByRole('button', { name: 'Table' })
      .click();
    await sqlEditor.fill('SELECT COUNT(*) AS row_total FROM data;');
    await page.getByRole('button', { name: 'Run SQL' }).click();
    await expect(rightPane.getByText(/1 row in \d+ ms/)).toBeVisible();
    await expect(rightPane.locator('td', { hasText: '60' })).toBeVisible();
  });

  test('queries JSON and Parquet datasets and enforces configurable Markdown row limits', async ({
    page,
  }) => {
    await page.goto('/');

    // 1. JSON dataset (20 rows) + Max MD rows = 10 truncation
    await selectFixtureFile(page, createEventsJsonPayload('service-events.json'));
    await expect(page.getByText('service-events.json')).toBeVisible();
    await expect(page.getByText('20 rows', { exact: true })).toBeVisible();

    const rightPane = page.locator('main > section').nth(1);
    await expect(rightPane.getByText(/20 rows in \d+ ms/)).toBeVisible();

    await rightPane.getByLabel('Maximum rows in copied Markdown table').selectOption('10');
    await expect(rightPane.getByText(/Markdown export includes the first/)).toBeVisible();

    await rightPane.getByRole('button', { name: 'Copy as Markdown table' }).click();
    const truncatedMd = await page.evaluate(() => navigator.clipboard.readText());
    const mdLines = truncatedMd.trim().split('\n');
    // 1 header line + 1 separator line + 10 data rows = 12 lines
    expect(mdLines).toHaveLength(12);

    // 2. Direct switch to Parquet dataset (4 rows)
    await selectFixtureFile(page, createInventoryParquetPayload('warehouse-stock.parquet'));
    await expect(page.getByText('warehouse-stock.parquet')).toBeVisible();
    await expect(page.getByText('4 rows', { exact: true })).toBeVisible();

    const sqlEditor = page.getByLabel(/SQL query on/);
    await sqlEditor.fill(
      'SELECT warehouse, SUM(stock) AS total_stock FROM data GROUP BY warehouse ORDER BY warehouse;',
    );
    await page.getByRole('button', { name: 'Run SQL' }).click();
    await expect(rightPane.getByText(/2 rows in \d+ ms/)).toBeVisible();

    await rightPane.getByRole('button', { name: 'Copy as Markdown table' }).click();
    const parquetMd = await page.evaluate(() => navigator.clipboard.readText());
    expect(parquetMd).toContain('| Berlin | 68 |');
    expect(parquetMd).toContain('| Madrid | 72 |');
  });
});
