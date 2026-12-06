import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { DataColumnSchema } from '../duckdb';
import type { DataModeState } from '../hooks/useDataMode';
import {
  copyTextToClipboard,
  downloadMarkdownFile,
  toMarkdownFilename,
} from '../utils/export';
import { formatResultAsMarkdownTable } from '../utils/markdownTable';
import DataTable from './DataTable';

type CountBpeFn = (text: string) => number;
let cachedTokenCounter: { count: CountBpeFn; encoding: string } | null = null;

interface SqlConsoleProps {
  dataMode: DataModeState;
  fileName: string;
}

type ResultViewMode = 'table' | 'markdown';

const MARKDOWN_ROW_LIMITS = [10, 25, 50, 100, 250, 500] as const;
const RESULT_PAGE_SIZE = 50 as const;
const numberFormat = new Intl.NumberFormat('en-US');

function quoteIdentifier(identifier: string): string {
  return `"${identifier.replace(/"/g, '""')}"`;
}

function buildSampleGroupByQuery(columns: readonly DataColumnSchema[]): string {
  if (columns.length === 0) {
    return 'SELECT COUNT(*) AS total_rows FROM data;';
  }
  const categoryCol = columns.find((c) => !c.isNumeric) ?? columns[0]!;
  const numericCol = columns.find((c) => c.isNumeric && c.name !== categoryCol.name);
  const groupIdent = quoteIdentifier(categoryCol.name);

  if (numericCol) {
    const numIdent = quoteIdentifier(numericCol.name);
    return `SELECT ${groupIdent}, COUNT(*) AS row_count, ROUND(AVG(${numIdent}), 2) AS avg_${numericCol.name.replace(/\W+/g, '_')}\nFROM data\nGROUP BY ${groupIdent}\nORDER BY row_count DESC\nLIMIT 25;`;
  }

  return `SELECT ${groupIdent}, COUNT(*) AS row_count\nFROM data\nGROUP BY ${groupIdent}\nORDER BY row_count DESC\nLIMIT 25;`;
}

export default function SqlConsole({ dataMode, fileName }: SqlConsoleProps) {
  const {
    status: datasetStatus,
    summary,
    sqlText,
    setSqlText,
    queryStatus,
    queryResult,
    queryError,
    runQuery,
  } = dataMode;

  const [markdownRowLimit, setMarkdownRowLimit] = useState<number>(50);
  const [resultView, setResultView] = useState<ResultViewMode>('table');
  const [resultPage, setResultPage] = useState(0);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setResultPage(0);
    setCopyState('idle');
  }, [queryResult, markdownRowLimit, fileName]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const formattedMarkdown = useMemo(() => {
    if (!queryResult || queryResult.columns.length === 0) {
      return { markdown: '', exportedRows: 0, totalRows: 0, truncated: false };
    }
    return formatResultAsMarkdownTable(
      queryResult.columns,
      queryResult.rows,
      queryResult.totalRows,
      { maxRows: markdownRowLimit },
    );
  }, [queryResult, markdownRowLimit]);

  const [tokenCounter, setTokenCounter] = useState<{ count: CountBpeFn; encoding: string } | null>(
    cachedTokenCounter,
  );

  useEffect(() => {
    if (cachedTokenCounter) return;
    let active = true;
    void import('../utils/tokens').then((mod) => {
      cachedTokenCounter = { count: mod.countBpeTokens, encoding: mod.TOKEN_ENCODING };
      if (active) setTokenCounter(cachedTokenCounter);
    });
    return () => {
      active = false;
    };
  }, []);

  const markdownTokens = useMemo(
    () =>
      formattedMarkdown.markdown && tokenCounter
        ? tokenCounter.count(formattedMarkdown.markdown)
        : null,
    [formattedMarkdown.markdown, tokenCounter],
  );

  const paginatedResultRows = useMemo(() => {
    if (!queryResult) return [];
    const start = resultPage * RESULT_PAGE_SIZE;
    return queryResult.rows.slice(start, start + RESULT_PAGE_SIZE);
  }, [queryResult, resultPage]);

  const hasResult = Boolean(queryResult && queryResult.columns.length > 0);
  const canRun = datasetStatus === 'ready' && queryStatus !== 'running';
  const downloadTarget = toMarkdownFilename(fileName);

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      if (canRun) {
        void runQuery();
      }
    }
  };

  const handleCopyMarkdown = async () => {
    if (!formattedMarkdown.markdown) return;
    const ok = await copyTextToClipboard(formattedMarkdown.markdown);
    setCopyState(ok ? 'copied' : 'failed');
    if (copyTimerRef.current !== null) {
      clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = setTimeout(() => {
      setCopyState('idle');
      copyTimerRef.current = null;
    }, 2000);
  };

  const handleDownloadMarkdown = () => {
    if (!formattedMarkdown.markdown) return;
    downloadMarkdownFile(formattedMarkdown.markdown, fileName);
  };

  const sampleGroupBySql = useMemo(
    () => buildSampleGroupByQuery(summary?.columns ?? []),
    [summary?.columns],
  );

  return (
    <div className="space-y-4">
      <div className="space-y-2.5 rounded-lg border border-zinc-200 bg-zinc-50 p-3.5 dark:border-zinc-800 dark:bg-zinc-900/50">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label
            htmlFor="localdoc-sql-editor"
            className="flex items-center gap-2 text-xs font-medium text-zinc-700 dark:text-zinc-300"
          >
            <span>SQL query on</span>
            <code className="rounded border border-zinc-200 bg-white px-1.5 py-0.5 font-mono text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100">
              data
            </code>
          </label>
          <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
            Ctrl/Cmd + Enter to run
          </span>
        </div>

        <textarea
          id="localdoc-sql-editor"
          value={sqlText}
          onChange={(e) => setSqlText(e.target.value)}
          onKeyDown={handleKeyDown}
          rows={4}
          spellCheck={false}
          placeholder="SELECT * FROM data LIMIT 50;"
          disabled={datasetStatus !== 'ready'}
          className="block w-full resize-y rounded-md border border-zinc-300 bg-white p-2.5 font-mono text-xs leading-relaxed text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 disabled:cursor-not-allowed disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder:text-zinc-600"
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-zinc-500 dark:text-zinc-400">Presets:</span>
            <button
              type="button"
              disabled={!canRun}
              onClick={() => void runQuery('SELECT * FROM data LIMIT 50;')}
              className="rounded border border-zinc-200 bg-white px-2 py-0.5 font-mono text-[11px] text-zinc-700 transition-colors hover:bg-zinc-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              Preview 50
            </button>
            <button
              type="button"
              disabled={!canRun}
              onClick={() => void runQuery(sampleGroupBySql)}
              className="rounded border border-zinc-200 bg-white px-2 py-0.5 font-mono text-[11px] text-zinc-700 transition-colors hover:bg-zinc-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              GROUP BY
            </button>
            <button
              type="button"
              disabled={!canRun}
              onClick={() => void runQuery('SUMMARIZE data;')}
              className="rounded border border-zinc-200 bg-white px-2 py-0.5 font-mono text-[11px] text-zinc-700 transition-colors hover:bg-zinc-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              SUMMARIZE
            </button>
          </div>

          <button
            type="button"
            disabled={!canRun}
            onClick={() => void runQuery()}
            className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-zinc-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
          >
            <svg
              viewBox="0 0 24 24"
              className="h-3.5 w-3.5"
              fill="currentColor"
              aria-hidden="true"
            >
              <path d="M8 5v14l11-7z" />
            </svg>
            {queryStatus === 'running' ? 'Running…' : 'Run SQL'}
          </button>
        </div>
      </div>

      {queryError && (
        <pre
          role="alert"
          className="whitespace-pre-wrap break-words rounded-lg border border-red-300 bg-red-50 p-3 font-mono text-xs leading-relaxed text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
        >
          {queryError}
        </pre>
      )}

      {hasResult && queryResult && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-white px-3 py-2.5 dark:border-zinc-800 dark:bg-zinc-900/60">
            <div className="flex flex-wrap items-center gap-2.5">
              <div
                role="group"
                aria-label="Result display mode"
                className="inline-flex rounded-lg border border-zinc-200 bg-zinc-100 p-0.5 dark:border-zinc-800 dark:bg-zinc-950"
              >
                <button
                  type="button"
                  aria-pressed={resultView === 'table'}
                  onClick={() => setResultView('table')}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 ${
                    resultView === 'table'
                      ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                      : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                  }`}
                >
                  Table
                </button>
                <button
                  type="button"
                  aria-pressed={resultView === 'markdown'}
                  onClick={() => setResultView('markdown')}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 ${
                    resultView === 'markdown'
                      ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                      : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                  }`}
                >
                  Markdown
                </button>
              </div>

              <span className="font-mono text-xs text-zinc-500 dark:text-zinc-400">
                {numberFormat.format(queryResult.totalRows)}{' '}
                {queryResult.totalRows === 1 ? 'row' : 'rows'} in {queryResult.elapsedMs} ms
              </span>

              {markdownTokens !== null && (
                <span
                  title={`Markdown table token count (${tokenCounter?.encoding ?? 'cl100k_base'})`}
                  className="rounded border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 font-mono text-[11px] text-zinc-600 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300"
                >
                  {numberFormat.format(markdownTokens)} tokens
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs text-zinc-600 dark:text-zinc-400">
                <span>Max MD rows</span>
                <select
                  aria-label="Maximum rows in copied Markdown table"
                  value={markdownRowLimit}
                  onChange={(e) => {
                    const parsed = Number.parseInt(e.target.value, 10);
                    if (Number.isFinite(parsed) && parsed > 0) {
                      setMarkdownRowLimit(parsed);
                    }
                  }}
                  className="rounded-md border border-zinc-200 bg-white px-2 py-1 font-mono text-xs text-zinc-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200"
                >
                  {MARKDOWN_ROW_LIMITS.map((limit) => (
                    <option key={limit} value={limit}>
                      {limit}
                    </option>
                  ))}
                </select>
              </label>

              <button
                type="button"
                onClick={() => void handleCopyMarkdown()}
                disabled={!formattedMarkdown.markdown}
                title={`Copy up to ${markdownRowLimit} result rows as a GFM Markdown table`}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 disabled:cursor-not-allowed disabled:opacity-50 ${
                  copyState === 'copied'
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-400'
                    : copyState === 'failed'
                      ? 'border-red-300 bg-red-50 text-red-700 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-300'
                      : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200 dark:hover:bg-zinc-800'
                }`}
              >
                <svg
                  viewBox="0 0 24 24"
                  className="h-3.5 w-3.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  {copyState === 'copied' ? (
                    <path d="m5 13 4 4L19 7" />
                  ) : (
                    <>
                      <rect x="9" y="9" width="13" height="13" rx="2" />
                      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                    </>
                  )}
                </svg>
                <span aria-live="polite">
                  {copyState === 'copied'
                    ? 'Copied'
                    : copyState === 'failed'
                      ? 'Copy failed'
                      : 'Copy as Markdown table'}
                </span>
              </button>

              <button
                type="button"
                onClick={handleDownloadMarkdown}
                disabled={!formattedMarkdown.markdown}
                title={`Save Markdown table as ${downloadTarget}`}
                className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-zinc-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
              >
                Download .md
              </button>
            </div>
          </div>

          {formattedMarkdown.truncated && (
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Markdown export includes the first{' '}
              <span className="font-mono font-medium">
                {numberFormat.format(formattedMarkdown.exportedRows)}
              </span>{' '}
              of{' '}
              <span className="font-mono font-medium">
                {numberFormat.format(formattedMarkdown.totalRows)}
              </span>{' '}
              query rows to keep LLM context compact.
            </p>
          )}

          {resultView === 'table' ? (
            <DataTable
              columns={queryResult.columns}
              rows={paginatedResultRows}
              totalRows={queryResult.rows.length}
              page={resultPage}
              pageSize={RESULT_PAGE_SIZE}
              loading={queryStatus === 'running'}
              onPageChange={(nextPage) => setResultPage(nextPage)}
            />
          ) : (
            <pre className="overflow-x-auto whitespace-pre rounded-lg border border-zinc-200 bg-zinc-50 p-3.5 font-mono text-xs leading-relaxed text-zinc-800 dark:border-zinc-800 dark:bg-zinc-900/50 dark:text-zinc-200">
              {formattedMarkdown.markdown}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}
