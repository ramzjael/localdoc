import type { DataColumnSchema } from '../duckdb/types';

function escapeMarkdownTableCell(value: string | null | undefined): string {
  if (value === null || value === undefined) return '';
  return value
    .replace(/\|/g, '\\|')
    .replace(/\r?\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface FormatMarkdownTableOptions {
  /** Maximum number of rows to include in the Markdown table so LLM context stays bounded. */
  maxRows?: number;
}

export interface FormattedMarkdownTable {
  markdown: string;
  exportedRows: number;
  totalRows: number;
  truncated: boolean;
}

/**
 * Formats tabular SQL query results into a valid GitHub Flavored Markdown (GFM) table
 * with right-aligned numeric columns and a configurable row limit.
 */
export function formatResultAsMarkdownTable(
  columns: readonly DataColumnSchema[],
  rows: ReadonlyArray<ReadonlyArray<string | null>>,
  totalRows: number = rows.length,
  options: FormatMarkdownTableOptions = {},
): FormattedMarkdownTable {
  if (columns.length === 0) {
    return {
      markdown: '',
      exportedRows: 0,
      totalRows: 0,
      truncated: false,
    };
  }

  const maxRows =
    options.maxRows !== undefined && Number.isFinite(options.maxRows) && options.maxRows > 0
      ? Math.floor(options.maxRows)
      : rows.length;

  const slicedRows = rows.slice(0, maxRows);
  const colCount = columns.length;

  const headerCells = columns.map((col, idx) => {
    const escaped = escapeMarkdownTableCell(col.name);
    return escaped || `col_${idx + 1}`;
  });

  const separatorCells = columns.map((col) => (col.isNumeric ? '---:' : '---'));

  const lines: string[] = [
    `| ${headerCells.join(' | ')} |`,
    `| ${separatorCells.join(' | ')} |`,
  ];

  for (const row of slicedRows) {
    const cells = Array.from({ length: colCount }, (_, idx) => escapeMarkdownTableCell(row[idx]));
    lines.push(`| ${cells.join(' | ')} |`);
  }

  const effectiveTotal = Math.max(totalRows, rows.length);

  return {
    markdown: lines.join('\n'),
    exportedRows: slicedRows.length,
    totalRows: effectiveTotal,
    truncated: effectiveTotal > slicedRows.length,
  };
}
