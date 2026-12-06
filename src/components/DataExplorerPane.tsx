import { useState } from 'react';
import type { DataModeState } from '../hooks/useDataMode';
import { formatBytes } from '../lib/format';
import { formatDetectedFileType } from '../utils/fileType';
import ColumnStats from './ColumnStats';
import DataTable from './DataTable';

type ExplorerTab = 'table' | 'stats';

interface DataExplorerPaneProps {
  file: File;
  dataMode: DataModeState;
  onChangeFile: () => void;
  onRemoveFile: () => void;
}

const numberFormat = new Intl.NumberFormat('en-US');

export default function DataExplorerPane({
  file,
  dataMode,
  onChangeFile,
  onRemoveFile,
}: DataExplorerPaneProps) {
  const [activeTab, setActiveTab] = useState<ExplorerTab>('table');
  const {
    status,
    summary,
    loadError,
    page,
    pageSize,
    tablePage,
    tableLoading,
    tableError,
    setPage,
    setPageSize,
    runQuery,
  } = dataMode;

  return (
    <div className="space-y-4">
      <div className="space-y-3 rounded-lg border border-zinc-200 bg-zinc-50 p-4 text-sm dark:border-zinc-800 dark:bg-zinc-900/50">
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">
          <dt className="text-zinc-500 dark:text-zinc-400">Name</dt>
          <dd className="break-all font-mono">{file.name}</dd>
          <dt className="text-zinc-500 dark:text-zinc-400">Type</dt>
          <dd className="break-all font-mono">{formatDetectedFileType(file)}</dd>
          <dt className="text-zinc-500 dark:text-zinc-400">Size</dt>
          <dd className="font-mono">{formatBytes(file.size)}</dd>
          {summary && (
            <>
              <dt className="text-zinc-500 dark:text-zinc-400">Shape</dt>
              <dd className="flex flex-wrap items-center gap-2 font-mono text-xs">
                <span>{numberFormat.format(summary.rowCount)} rows</span>
                <span className="text-zinc-300 dark:text-zinc-700">×</span>
                <span>{numberFormat.format(summary.columns.length)} columns</span>
                <span className="rounded border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[11px] font-medium text-indigo-700 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-300">
                  table: {summary.tableName}
                </span>
              </dd>
            </>
          )}
        </dl>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onChangeFile}
              className="rounded-md bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-zinc-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
            >
              Change file
            </button>
            <button
              type="button"
              onClick={onRemoveFile}
              className="rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-sm text-zinc-700 transition-colors hover:bg-zinc-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              Remove file
            </button>
          </div>

          {summary && (
            <div
              role="tablist"
              aria-label="Dataset view"
              className="inline-flex rounded-lg border border-zinc-200 bg-zinc-100 p-0.5 dark:border-zinc-800 dark:bg-zinc-950"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'table'}
                onClick={() => setActiveTab('table')}
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 ${
                  activeTab === 'table'
                    ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                    : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                }`}
              >
                Table
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'stats'}
                onClick={() => setActiveTab('stats')}
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 ${
                  activeTab === 'stats'
                    ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                    : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                }`}
              >
                Column Stats ({summary.columns.length})
              </button>
            </div>
          )}
        </div>
      </div>

      {status === 'loading' && (
        <p
          role="status"
          aria-live="polite"
          className="py-10 text-center text-sm text-zinc-500 dark:text-zinc-400"
        >
          Loading dataset into local DuckDB-WASM worker…
        </p>
      )}

      {status === 'error' && (
        <p
          role="alert"
          className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
        >
          Could not load this dataset: {loadError}
        </p>
      )}

      {status === 'ready' && summary && (
        <div>
          {activeTab === 'table' ? (
            <DataTable
              columns={tablePage?.columns ?? summary.columns}
              rows={tablePage?.rows ?? []}
              totalRows={summary.rowCount}
              page={page}
              pageSize={pageSize}
              loading={tableLoading}
              error={tableError}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
            />
          ) : (
            <ColumnStats
              stats={summary.stats}
              onSelectColumnQuery={(sql) => {
                void runQuery(sql);
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}
