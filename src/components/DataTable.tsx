import type { DataColumnSchema } from '../duckdb';
import type { DataPageSize } from '../hooks/useDataMode';

interface DataTableProps {
  columns: readonly DataColumnSchema[];
  rows: ReadonlyArray<ReadonlyArray<string | null>>;
  totalRows: number;
  page: number;
  pageSize: DataPageSize;
  loading?: boolean;
  error?: string | null;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (size: DataPageSize) => void;
}

const numberFormat = new Intl.NumberFormat('en-US');
const PAGE_SIZES: readonly DataPageSize[] = [50, 100, 250];

export default function DataTable({
  columns,
  rows,
  totalRows,
  page,
  pageSize,
  loading = false,
  error = null,
  onPageChange,
  onPageSizeChange,
}: DataTableProps) {
  const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));
  const startRow = totalRows === 0 ? 0 : page * pageSize + 1;
  const endRow = totalRows === 0 ? 0 : Math.min(totalRows, page * pageSize + rows.length);

  if (error) {
    return (
      <p
        role="alert"
        className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
      >
        Could not load rows: {error}
      </p>
    );
  }

  if (columns.length === 0) {
    return (
      <p className="rounded-lg border border-zinc-200 bg-zinc-50 p-6 text-center text-sm text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/40 dark:text-zinc-400">
        No columns to display.
      </p>
    );
  }

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-600 dark:text-zinc-400">
        <div className="flex items-center gap-2">
          <span className="font-mono">
            {totalRows === 0
              ? '0 rows'
              : `Rows ${numberFormat.format(startRow)}–${numberFormat.format(endRow)} of ${numberFormat.format(totalRows)}`}
          </span>
          {loading && (
            <span className="text-zinc-400 dark:text-zinc-500" aria-live="polite">
              Loading…
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onPageSizeChange && (
            <label className="inline-flex items-center gap-1.5">
              <span>Rows/page</span>
              <select
                aria-label="Rows per page"
                value={pageSize}
                onChange={(e) => {
                  const parsed = Number.parseInt(e.target.value, 10);
                  if (parsed === 50 || parsed === 100 || parsed === 250) {
                    onPageSizeChange(parsed);
                  }
                }}
                className="rounded-md border border-zinc-200 bg-white px-2 py-1 font-mono text-xs text-zinc-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200"
              >
                {PAGE_SIZES.map((size) => (
                  <option key={size} value={size}>
                    {size}
                  </option>
                ))}
              </select>
            </label>
          )}

          <div className="inline-flex items-center gap-1" role="navigation" aria-label="Table pagination">
            <button
              type="button"
              onClick={() => onPageChange(0)}
              disabled={page <= 0 || loading}
              aria-label="First page"
              title="First page"
              className="rounded-md border border-zinc-200 bg-white px-2 py-1 font-mono text-xs text-zinc-700 transition-colors hover:bg-zinc-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              «
            </button>
            <button
              type="button"
              onClick={() => onPageChange(page - 1)}
              disabled={page <= 0 || loading}
              className="rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              Prev
            </button>
            <span className="px-1.5 font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
              {numberFormat.format(page + 1)} / {numberFormat.format(totalPages)}
            </span>
            <button
              type="button"
              onClick={() => onPageChange(page + 1)}
              disabled={page >= totalPages - 1 || loading}
              className="rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              Next
            </button>
            <button
              type="button"
              onClick={() => onPageChange(totalPages - 1)}
              disabled={page >= totalPages - 1 || loading}
              aria-label="Last page"
              title="Last page"
              className="rounded-md border border-zinc-200 bg-white px-2 py-1 font-mono text-xs text-zinc-700 transition-colors hover:bg-zinc-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              »
            </button>
          </div>
        </div>
      </div>

      <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900/40">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900">
              <th
                scope="col"
                className="w-12 border-r border-zinc-200 px-2.5 py-2 text-right font-mono text-[11px] font-medium text-zinc-400 dark:border-zinc-800 dark:text-zinc-500"
              >
                #
              </th>
              {columns.map((col, idx) => (
                <th
                  key={`${col.name}-${idx}`}
                  scope="col"
                  className={`px-3 py-2 align-top font-semibold text-zinc-900 dark:text-zinc-100 ${
                    col.isNumeric ? 'text-right' : 'text-left'
                  }`}
                >
                  <div className="whitespace-nowrap">{col.name}</div>
                  <div className="mt-0.5 font-mono text-[10px] font-normal uppercase tracking-wide text-zinc-400 dark:text-zinc-500">
                    {col.type}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={columns.length + 1}
                  className="px-4 py-8 text-center text-xs text-zinc-500 dark:text-zinc-400"
                >
                  No rows returned.
                </td>
              </tr>
            ) : (
              rows.map((row, rowIdx) => {
                const rowNumber = page * pageSize + rowIdx + 1;
                return (
                  <tr
                    key={rowNumber}
                    className="transition-colors hover:bg-zinc-50/90 dark:hover:bg-zinc-800/40"
                  >
                    <td className="border-r border-zinc-100 px-2.5 py-1.5 text-right font-mono text-[11px] text-zinc-400 tabular-nums dark:border-zinc-800/80 dark:text-zinc-500">
                      {numberFormat.format(rowNumber)}
                    </td>
                    {columns.map((col, colIdx) => {
                      const cell = row[colIdx] ?? null;
                      return (
                        <td
                          key={`${col.name}-${colIdx}`}
                          className={`max-w-xs truncate px-3 py-1.5 align-top font-mono text-zinc-800 dark:text-zinc-200 ${
                            col.isNumeric ? 'text-right tabular-nums' : 'text-left'
                          }`}
                          title={cell ?? 'NULL'}
                        >
                          {cell === null ? (
                            <span className="rounded bg-zinc-100 px-1 py-0.5 text-[10px] font-normal italic text-zinc-400 dark:bg-zinc-800 dark:text-zinc-500">
                              NULL
                            </span>
                          ) : (
                            cell
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
