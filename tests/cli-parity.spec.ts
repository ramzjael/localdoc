import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import {
  createMultiBatchPdfPayload,
  createSalesCsvPayload,
  createScannedPdfPayload,
  createStructuredDocxPayload,
} from './helpers/fixtures';
import { expect, selectFixtureFile, test } from './helpers/guards';

const execFileAsync = promisify(execFile);
const CLI_PATH = resolve(process.cwd(), 'cli/dist/localdoc.mjs');

interface CliRunResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

async function runCli(args: readonly string[], nodeFlags: readonly string[] = []): Promise<CliRunResult> {
  try {
    const { stdout, stderr } = await execFileAsync(
      process.execPath,
      [...nodeFlags, CLI_PATH, ...args],
      {
        cwd: process.cwd(),
        encoding: 'utf8',
        maxBuffer: 16 * 1024 * 1024,
      },
    );
    return { exitCode: 0, stdout, stderr };
  } catch (error: unknown) {
    if (error && typeof error === 'object' && 'code' in error) {
      const execErr = error as { code?: number | string; stdout?: string; stderr?: string };
      return {
        exitCode: typeof execErr.code === 'number' ? execErr.code : 1,
        stdout: execErr.stdout ?? '',
        stderr: execErr.stderr ?? '',
      };
    }
    throw error;
  }
}

function snapshotDirectoryHashes(dirPath: string): Record<string, string> {
  const snapshot: Record<string, string> = {};
  for (const entry of readdirSync(dirPath).sort()) {
    const fullPath = join(dirPath, entry);
    if (statSync(fullPath).isFile()) {
      snapshot[entry] = createHash('sha256').update(readFileSync(fullPath)).digest('hex');
    }
  }
  return snapshot;
}

function parseCliStats(stderr: string): {
  encoding: string;
  rawTokens: string;
  cleanTokens: string;
  savings: string;
} {
  const readField = (label: string): string => {
    const match = new RegExp(`^\\s*${label}\\s+(.+)$`, 'm').exec(stderr);
    return match?.[1]?.trim() ?? '';
  };
  return {
    encoding: readField('encoding'),
    rawTokens: readField('raw tokens'),
    cleanTokens: readField('clean tokens'),
    savings: readField('savings'),
  };
}

test.describe('CLI end-to-end behavior, offline guarantee, and Web parity', () => {
  test.beforeAll(async () => {
    if (!existsSync(CLI_PATH)) {
      await execFileAsync('npm', ['run', 'build:cli'], { cwd: process.cwd() });
    }
  });

  test('prints clean --help and --version output to stdout with exit code 0', async () => {
    const helpRes = await runCli(['--help']);
    expect(helpRes.exitCode).toBe(0);
    expect(helpRes.stderr).toBe('');
    expect(helpRes.stdout).toContain('Usage:');
    expect(helpRes.stdout).toContain('localdoc <file.pdf|file.docx>');
    expect(helpRes.stdout).toContain('100% local and offline');

    const versionRes = await runCli(['--version']);
    expect(versionRes.exitCode).toBe(0);
    expect(versionRes.stderr).toBe('');
    expect(versionRes.stdout.trim()).toMatch(/^\d+\.\d+\.\d+$/);
  });

  test('produces identical Markdown and token metrics in CLI and Web UI for PDF, DOCX, and corpus documents', async ({
    page,
  }, testInfo) => {
    const workDir = testInfo.outputPath('cli-parity');
    await mkdir(workDir, { recursive: true });

    const corpusDir = resolve(process.cwd(), 'corpus');
    const corpusBefore = snapshotDirectoryHashes(corpusDir);

    await page.goto('/');

    // 1. Multi-batch PDF parity (stdout, -o file, and --stats vs Web UI)
    const pdfPayload = createMultiBatchPdfPayload('quarterly-report.pdf');
    const pdfPath = join(workDir, pdfPayload.name);
    const pdfOutPath = join(workDir, 'out', 'quarterly-report.md');
    await writeFile(pdfPath, pdfPayload.buffer);

    await selectFixtureFile(page, pdfPayload);
    const tokenRegion = page.getByRole('region', { name: 'Token metrics' });
    await expect(tokenRegion).toBeVisible();
    await page.getByRole('button', { name: 'Copy Markdown' }).click();
    await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
    const webPdfMarkdown = await page.evaluate(() => navigator.clipboard.readText());
    const webPdfTokenText = (await tokenRegion.textContent()) ?? '';

    const cliPdfStdout = await runCli([pdfPath]);
    expect(cliPdfStdout.exitCode).toBe(0);
    expect(cliPdfStdout.stderr).toBe('');
    expect(cliPdfStdout.stdout).toBe(`${webPdfMarkdown}\n`);

    const cliPdfFile = await runCli([pdfPath, '-o', pdfOutPath, '--stats']);
    expect(cliPdfFile.exitCode).toBe(0);
    expect(cliPdfFile.stdout).toBe('');
    expect(await readFile(pdfOutPath, 'utf8')).toBe(`${webPdfMarkdown}\n`);

    const pdfStats = parseCliStats(cliPdfFile.stderr);
    expect(pdfStats.encoding).toBe('cl100k_base');
    expect(webPdfTokenText).toContain(`Raw:${pdfStats.rawTokens}`);
    expect(webPdfTokenText).toContain(`Clean MD:${pdfStats.cleanTokens}`);
    expect(webPdfTokenText).toContain(`Savings:${pdfStats.savings}`);

    // 2. Structured DOCX parity (stdout, -o file, and --stats vs Web UI)
    const docxPayload = createStructuredDocxPayload('architecture-notes.docx');
    const docxPath = join(workDir, docxPayload.name);
    const docxOutPath = join(workDir, 'out', 'architecture-notes.md');
    await writeFile(docxPath, docxPayload.buffer);

    await selectFixtureFile(page, docxPayload);
    await expect(page.getByRole('article', { name: 'DOCX document preview' })).toBeVisible();
    await expect(tokenRegion).toBeVisible();
    await page.getByRole('button', { name: 'Copy Markdown' }).click();
    await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
    const webDocxMarkdown = await page.evaluate(() => navigator.clipboard.readText());
    const webDocxTokenText = (await tokenRegion.textContent()) ?? '';

    const cliDocxStdout = await runCli([docxPath, '--stats']);
    expect(cliDocxStdout.exitCode).toBe(0);
    expect(cliDocxStdout.stdout).toBe(`${webDocxMarkdown}\n`);

    const cliDocxFile = await runCli([docxPath, '-o', docxOutPath]);
    expect(cliDocxFile.exitCode).toBe(0);
    expect(cliDocxFile.stdout).toBe('');
    expect(await readFile(docxOutPath, 'utf8')).toBe(`${webDocxMarkdown}\n`);

    const docxStats = parseCliStats(cliDocxStdout.stderr);
    expect(docxStats.encoding).toBe('cl100k_base');
    expect(webDocxTokenText).toContain(`Raw:${docxStats.rawTokens}`);
    expect(webDocxTokenText).toContain(`Clean MD:${docxStats.cleanTokens}`);
    expect(webDocxTokenText).toContain(`Savings:${docxStats.savings}`);

    // 3. Read-only parity check over any PDF/DOCX evaluation files in corpus/
    const corpusDocFiles = Object.keys(corpusBefore).filter((name) => /\.(?:pdf|docx)$/i.test(name));
    for (const fileName of corpusDocFiles) {
      const fullPath = join(corpusDir, fileName);
      const cliRes = await runCli([fullPath]);

      await page.locator('input[type="file"]').setInputFiles(fullPath);
      if (cliRes.exitCode === 0) {
        await expect(tokenRegion).toBeVisible();
        await page.getByRole('button', { name: 'Copy Markdown' }).click();
        await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
        const webMd = await page.evaluate(() => navigator.clipboard.readText());
        expect(cliRes.stdout).toBe(`${webMd}\n`);
      } else if (cliRes.exitCode === 3) {
        await expect(page.getByRole('status')).toBeVisible();
      }
      await page.getByRole('button', { name: 'Remove file' }).click();
    }

    expect(snapshotDirectoryHashes(corpusDir)).toEqual(corpusBefore);
  });

  test('enforces documented exit codes (1, 2, 3), keeps stdout clean on errors, and runs without network permissions', async ({}, testInfo) => {
    const workDir = testInfo.outputPath('cli-errors');
    await mkdir(workDir, { recursive: true });

    // Exit code 3: scanned PDF without text layer
    const scannedPath = join(workDir, 'scanned.pdf');
    const unwrittenOut = join(workDir, 'should-not-exist.md');
    await writeFile(scannedPath, createScannedPdfPayload().buffer);
    const scannedRes = await runCli([scannedPath, '-o', unwrittenOut]);
    expect(scannedRes.exitCode).toBe(3);
    expect(scannedRes.stdout).toBe('');
    expect(scannedRes.stderr).toContain('No text layer found');
    expect(existsSync(unwrittenOut)).toBe(false);

    // Exit code 2: Data Mode files, unsupported extensions, missing files, bad flags
    const csvPath = join(workDir, 'sales.csv');
    await writeFile(csvPath, createSalesCsvPayload().buffer);
    const csvRes = await runCli([csvPath]);
    expect(csvRes.exitCode).toBe(2);
    expect(csvRes.stdout).toBe('');
    expect(csvRes.stderr).toContain('Data Mode');

    const missingRes = await runCli([join(workDir, 'missing.pdf')]);
    expect(missingRes.exitCode).toBe(2);
    expect(missingRes.stdout).toBe('');
    expect(missingRes.stderr).toContain('Input file not found');

    const noArgsRes = await runCli([]);
    expect(noArgsRes.exitCode).toBe(2);
    expect(noArgsRes.stdout).toBe('');
    expect(noArgsRes.stderr).toContain('Missing input file');

    // Exit code 1: corrupted PDF and corrupted DOCX
    const corruptPdfPath = join(workDir, 'corrupt.pdf');
    await writeFile(corruptPdfPath, 'not a valid pdf');
    const corruptPdfRes = await runCli([corruptPdfPath]);
    expect(corruptPdfRes.exitCode).toBe(1);
    expect(corruptPdfRes.stdout).toBe('');
    expect(corruptPdfRes.stderr).toContain('not a valid PDF');

    const corruptDocxPath = join(workDir, 'corrupt.docx');
    await writeFile(corruptDocxPath, 'not a valid zip');
    const corruptDocxRes = await runCli([corruptDocxPath]);
    expect(corruptDocxRes.exitCode).toBe(1);
    expect(corruptDocxRes.stdout).toBe('');
    expect(corruptDocxRes.stderr).toContain('Failed to read the DOCX file');

    // Verifiable offline execution: runs under Node permission model with --allow-net omitted
    const validPdfPath = join(workDir, 'offline-check.pdf');
    await writeFile(validPdfPath, createMultiBatchPdfPayload().buffer);
    const offlineRes = await runCli(
      [validPdfPath, '--stats'],
      ['--permission', '--allow-fs-read=*'],
    );
    expect(offlineRes.exitCode).toBe(0);
    expect(offlineRes.stdout).toContain('# Quarterly Operations Report');
    expect(offlineRes.stderr).toContain('cl100k_base');
  });
});
