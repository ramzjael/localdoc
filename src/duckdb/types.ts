import type { DataFileFormat } from '../utils/fileType';

export type { DataFileFormat };

export interface DataColumnSchema {
  name: string;
  type: string;
  isNumeric: boolean;
}

export interface ColumnStat {
  name: string;
  type: string;
  isNumeric: boolean;
  totalCount: number;
  nullCount: number;
  nullPercentage: number;
  approxUnique: number;
  min: string | null;
  max: string | null;
  avg: string | null;
  std: string | null;
  median: string | null;
}

export interface SqlQueryResult {
  columns: DataColumnSchema[];
  rows: Array<Array<string | null>>;
  totalRows: number;
  truncated: boolean;
  elapsedMs: number;
}

export interface LoadedDatasetSummary {
  tableName: 'data';
  format: DataFileFormat;
  rowCount: number;
  columns: DataColumnSchema[];
  stats: ColumnStat[];
}
