import type { ColumnStat } from '../duckdb';

interface ColumnStatsProps {
  stats: readonly ColumnStat[];
  onSelectColumnQuery?: (sql: string) => void;
}

const numberFormat = new Intl.NumberFormat('en-US');

function quoteIdentifier(identifier: string): string {
  return `"${identifier.replace(/"/g, '""')}"`;
}

export default function ColumnStats({ stats, onSelectColumnQuery }: ColumnStatsProps) {
  if (stats.length === 0) {
    return (
      <p className="rounded-lg border border-zinc-200 bg-zinc-50 p-6 text-center text-sm text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/40 dark:text-zinc-400">
        No column statistics available.
      </p>
    );
  }

  return (
    <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900/40">
      <table className="w-full border-collapse text-left text-xs">
        <thead>
          <tr className="border-b border-zinc-200 bg-zinc-50 text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
            <th scope="col" className="px-3 py-2 font-semibold">
              Column
            </th>
            <th scope="col" className="px-3 py-2 font-semibold">
              Type
            </th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">
              Nulls
            </th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">
              Distinct
            </th>
            <th scope="col" className="px-3 py-2 font-semibold">
              Min
            </th>
            <th scope="col" className="px-3 py-2 font-semibold">
              Max
            </th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">
              Mean
            </th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">
              Median
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
          {stats.map((col, idx) => {
            const nullPctLabel = `${col.nullPercentage.toFixed(col.nullPercentage === 0 ? 0 : 1)}%`;
            const quotedCol = quoteIdentifier(col.name);
            const groupSql = `SELECT ${quotedCol}, COUNT(*) AS count\nFROM data\nGROUP BY ${quotedCol}\nORDER BY count DESC\nLIMIT 25;`;

            return (
              <tr
                key={`${col.name}-${idx}`}
                className="transition-colors hover:bg-zinc-50/90 dark:hover:bg-zinc-800/40"
              >
                <td className="px-3 py-2 font-mono font-medium text-zinc-900 dark:text-zinc-100">
                  {onSelectColumnQuery ? (
                    <button
                      type="button"
                      onClick={() => onSelectColumnQuery(groupSql)}
                      title={`Run GROUP BY breakdown for ${col.name}`}
                      className="text-left underline decoration-zinc-300 underline-offset-2 hover:decoration-indigo-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 dark:decoration-zinc-700 dark:hover:decoration-indigo-400"
                    >
                      {col.name}
                    </button>
                  ) : (
                    col.name
                  )}
                </td>
                <td className="whitespace-nowrap px-3 py-2">
                  <span className="inline-flex rounded border border-zinc-200 bg-zinc-100 px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                    {col.type}
                  </span>
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                  <span>{numberFormat.format(col.nullCount)}</span>
                  <span className="ml-1 text-[11px] text-zinc-400 dark:text-zinc-500">
                    ({nullPctLabel})
                  </span>
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                  {numberFormat.format(col.approxUnique)}
                </td>
                <td
                  className="max-w-36 truncate px-3 py-2 font-mono text-zinc-700 dark:text-zinc-300"
                  title={col.min ?? '—'}
                >
                  {col.min ?? <span className="text-zinc-400 dark:text-zinc-600">—</span>}
                </td>
                <td
                  className="max-w-36 truncate px-3 py-2 font-mono text-zinc-700 dark:text-zinc-300"
                  title={col.max ?? '—'}
                >
                  {col.max ?? <span className="text-zinc-400 dark:text-zinc-600">—</span>}
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                  {col.avg ?? <span className="text-zinc-400 dark:text-zinc-600">—</span>}
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                  {col.median ?? <span className="text-zinc-400 dark:text-zinc-600">—</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
