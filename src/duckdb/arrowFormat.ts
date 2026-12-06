import type { DataColumnSchema } from './types';

/**
 * Structural interfaces matching Apache Arrow's Table/Schema/Field/DataType/Vector objects
 * returned by `@duckdb/duckdb-wasm` without importing a duplicate runtime copy of `apache-arrow`.
 */
export interface ArrowDataTypeLike {
  readonly typeId: number;
  readonly precision?: number;
  readonly scale?: number;
  readonly bitWidth?: number;
  readonly isSigned?: boolean;
  readonly children?: ReadonlyArray<ArrowFieldLike>;
  toString(): string;
}

export interface ArrowFieldLike {
  readonly name: string;
  readonly type: ArrowDataTypeLike;
}

export interface ArrowVectorLike {
  readonly length: number;
  get(index: number): unknown;
}

export interface ArrowTableLike {
  readonly numRows: number;
  readonly schema: {
    readonly fields: ReadonlyArray<ArrowFieldLike>;
  };
  getChildAt(index: number): ArrowVectorLike | null;
}

// Apache Arrow Type enum values (apache-arrow/enum.ts)
function isIntTypeId(id: number): boolean {
  return id === 2 || (id <= -2 && id >= -9);
}

function isFloatTypeId(id: number): boolean {
  return id === 3 || (id <= -10 && id >= -12);
}

function isDecimalTypeId(id: number): boolean {
  return id === 7;
}

function isDateTypeId(id: number): boolean {
  return id === 8 || id === -13 || id === -14;
}

function isTimeTypeId(id: number): boolean {
  return id === 9 || (id <= -19 && id >= -22);
}

function isTimestampTypeId(id: number): boolean {
  return id === 10 || (id <= -15 && id >= -18);
}

function isBoolTypeId(id: number): boolean {
  return id === 6;
}

function isUtf8TypeId(id: number): boolean {
  return id === 5;
}

function isBinaryTypeId(id: number): boolean {
  return id === 4 || id === 15;
}

function isListTypeId(id: number): boolean {
  return id === 12 || id === 16;
}

const NUMERIC_SQL_TYPE_RE =
  /^(?:TINYINT|SMALLINT|INTEGER|INT|BIGINT|HUGEINT|UTINYINT|USMALLINT|UINTEGER|UBIGINT|UHUGEINT|INT\d+|UINT\d+|FLOAT|REAL|DOUBLE|DECIMAL|NUMERIC)\b/i;

/** Checks whether a DuckDB SQL type string or Arrow DataType represents a numeric column. */
export function isNumericSqlType(sqlType: string): boolean {
  return NUMERIC_SQL_TYPE_RE.test(sqlType.trim());
}

export function isNumericArrowType(dataType: ArrowDataTypeLike): boolean {
  const id = dataType.typeId;
  return isIntTypeId(id) || isFloatTypeId(id) || isDecimalTypeId(id);
}

/** Readable SQL-like type label derived from an Apache Arrow DataType when SQL type is unavailable. */
export function formatArrowDataType(dataType: ArrowDataTypeLike): string {
  const id = dataType.typeId;
  if (isIntTypeId(id)) {
    const prefix = dataType.isSigned === false ? 'UINT' : 'INT';
    return `${prefix}${dataType.bitWidth ?? 32}`;
  }
  if (isFloatTypeId(id)) {
    return dataType.precision === 1 ? 'FLOAT' : 'DOUBLE';
  }
  if (isDecimalTypeId(id)) {
    return `DECIMAL(${dataType.precision ?? 38},${dataType.scale ?? 0})`;
  }
  if (isBoolTypeId(id)) return 'BOOLEAN';
  if (isUtf8TypeId(id)) return 'VARCHAR';
  if (isDateTypeId(id)) return 'DATE';
  if (isTimestampTypeId(id)) return 'TIMESTAMP';
  if (isTimeTypeId(id)) return 'TIME';
  if (isListTypeId(id)) {
    const child = dataType.children?.[0];
    return child ? `${formatArrowDataType(child.type)}[]` : 'LIST';
  }
  if (id === 13) return 'STRUCT';
  if (id === 17) return 'MAP';
  if (isBinaryTypeId(id)) return 'BLOB';
  return dataType.toString();
}

export function formatScaledDecimal(unscaledStr: string, scale: number): string {
  const trimmed = unscaledStr.trim();
  if (!trimmed) return '0';
  if (scale <= 0) {
    return scale === 0 ? trimmed : `${trimmed}${'0'.repeat(-scale)}`;
  }
  const negative = trimmed.startsWith('-');
  const digits = negative ? trimmed.slice(1) : trimmed;
  const padded = digits.padStart(scale + 1, '0');
  const splitIdx = padded.length - scale;
  return `${negative ? '-' : ''}${padded.slice(0, splitIdx)}.${padded.slice(splitIdx)}`;
}

function jsonReplacer(_key: string, val: unknown): unknown {
  if (typeof val === 'bigint') return val.toString();
  return val;
}

function formatIsoTimestamp(ms: number): string {
  if (!Number.isFinite(ms)) return String(ms);
  const iso = new Date(ms).toISOString();
  return iso.replace('T', ' ').replace(/\.000Z$/, '').replace(/Z$/, '');
}

/** Converts a single Apache Arrow vector cell value into a clean string (or null for SQL NULL). */
export function formatArrowCell(value: unknown, dataType: ArrowDataTypeLike): string | null {
  if (value === null || value === undefined) return null;

  const id = dataType.typeId;

  if (isDecimalTypeId(id)) {
    return formatScaledDecimal(String(value), dataType.scale ?? 0);
  }

  if (isDateTypeId(id)) {
    if (value instanceof Date) {
      return Number.isNaN(value.getTime()) ? String(value) : value.toISOString().slice(0, 10);
    }
    if (typeof value === 'number' || typeof value === 'bigint') {
      const d = new Date(Number(value));
      return Number.isNaN(d.getTime()) ? String(value) : d.toISOString().slice(0, 10);
    }
  }

  if (isTimestampTypeId(id)) {
    if (value instanceof Date) {
      return formatIsoTimestamp(value.getTime());
    }
    if (typeof value === 'number') {
      return formatIsoTimestamp(value);
    }
    if (typeof value === 'bigint') {
      return formatIsoTimestamp(Number(value));
    }
  }

  if (typeof value === 'bigint') {
    return value.toString();
  }

  if (typeof value === 'number') {
    if (Object.is(value, -0)) return '0';
    return String(value);
  }

  if (typeof value === 'boolean') {
    return value ? 'true' : 'false';
  }

  if (typeof value === 'string') {
    return value;
  }

  if (value instanceof Date) {
    return formatIsoTimestamp(value.getTime());
  }

  if (value instanceof Uint8Array) {
    const previewLen = Math.min(value.length, 32);
    let hex = '0x';
    for (let i = 0; i < previewLen; i++) {
      hex += (value[i] ?? 0).toString(16).padStart(2, '0');
    }
    return value.length > previewLen ? `${hex}… (${value.length} B)` : hex;
  }

  if (typeof value === 'object') {
    const withToJson = value as { toJSON?: () => unknown };
    const plain = typeof withToJson.toJSON === 'function' ? withToJson.toJSON() : value;
    try {
      return JSON.stringify(plain, jsonReplacer);
    } catch {
      return String(value);
    }
  }

  return String(value);
}

export interface ExtractedArrowData {
  columns: DataColumnSchema[];
  rows: Array<Array<string | null>>;
  totalRows: number;
  truncated: boolean;
}

/**
 * Extracts schema metadata and at most `maxRows` formatted rows from an Apache Arrow Table,
 * keeping memory bounded on 8 GB RAM machines even if a query returns many rows.
 */
export function extractArrowTableRows(
  table: ArrowTableLike,
  maxRows = 5_000,
  sqlTypeMap?: ReadonlyMap<string, string>,
): ExtractedArrowData {
  const fields = table.schema.fields;
  const columns: DataColumnSchema[] = fields.map((field) => {
    const overrideType = sqlTypeMap?.get(field.name);
    const typeLabel = overrideType ?? formatArrowDataType(field.type);
    const isNumeric = overrideType
      ? isNumericSqlType(overrideType)
      : isNumericArrowType(field.type);
    return {
      name: field.name,
      type: typeLabel,
      isNumeric,
    };
  });

  const totalRows = table.numRows;
  const limit = Math.min(totalRows, Math.max(0, maxRows));
  const vectors = fields.map((_, colIdx) => table.getChildAt(colIdx));
  const rows: Array<Array<string | null>> = new Array(limit);

  for (let rowIdx = 0; rowIdx < limit; rowIdx++) {
    const row: Array<string | null> = new Array(fields.length);
    for (let colIdx = 0; colIdx < fields.length; colIdx++) {
      const vec = vectors[colIdx];
      const field = fields[colIdx]!;
      const rawVal: unknown = vec ? vec.get(rowIdx) : null;
      row[colIdx] = formatArrowCell(rawVal, field.type);
    }
    rows[rowIdx] = row;
  }

  return {
    columns,
    rows,
    totalRows,
    truncated: totalRows > limit,
  };
}
