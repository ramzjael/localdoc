import type * as DuckDbNamespace from '@duckdb/duckdb-wasm';
import { getDuckDbBundles } from '../lib/duckdbAssets';
import { extractArrowTableRows, isNumericSqlType } from './arrowFormat';
import { normalizeJsonTextForDuckDb } from './jsonNormalize';
import { formatDuckDbError, validateReadOnlySql } from './sqlGuard';
import type {
  ColumnStat,
  DataColumnSchema,
  DataFileFormat,
  LoadedDatasetSummary,
  SqlQueryResult,
} from './types';

type DuckDbModule = typeof DuckDbNamespace;

interface DuckDbSession {
  duckdb: DuckDbModule;
  db: DuckDbNamespace.AsyncDuckDB;
  conn: DuckDbNamespace.AsyncDuckDBConnection;
  worker: Worker;
}

let activeSessionPromise: Promise<DuckDbSession> | null = null;
let registeredFileName: string | null = null;
let fileSeq = 0;
let desiredDataSession = false;
let idleTerminationTimer: ReturnType<typeof setTimeout> | null = null;

/** Grace period before terminating an unused DuckDB Web Worker after leaving Data Mode. */
const LEAVE_DATA_MODE_IDLE_MS = 250;

/** Serializes async operations against the shared DuckDB worker connection. */
let operationChain: Promise<void> = Promise.resolve();

function runSerialized<T>(task: () => Promise<T>): Promise<T> {
  const result = operationChain.then(task, task);
  operationChain = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

function cancelIdleTermination(): void {
  if (idleTerminationTimer !== null) {
    clearTimeout(idleTerminationTimer);
    idleTerminationTimer = null;
  }
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException('Dataset operation cancelled', 'AbortError');
  }
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}

async function createSession(): Promise<DuckDbSession> {
  const duckdb = await import('@duckdb/duckdb-wasm');
  const bundles = getDuckDbBundles();
  const bundle = await duckdb.selectBundle(bundles);
  if (!bundle.mainWorker) {
    throw new Error('Could not resolve local DuckDB Web Worker bundle');
  }

  const worker = new Worker(bundle.mainWorker);
  const logger = new duckdb.VoidLogger();
  const db = new duckdb.AsyncDuckDB(logger, worker);
  await db.instantiate(bundle.mainModule, bundle.pthreadWorker);
  await db.open({
    query: {
      castBigIntToDouble: false,
      castDecimalToDouble: false,
      castTimestampToDate: true,
    },
  });
  const conn = await db.connect();
  return { duckdb, db, conn, worker };
}

function getSession(): Promise<DuckDbSession> {
  if (!activeSessionPromise) {
    activeSessionPromise = createSession().catch((err: unknown) => {
      activeSessionPromise = null;
      throw err;
    });
  }
  return activeSessionPromise;
}

async function dropExistingDataRelation(
  db: DuckDbNamespace.AsyncDuckDB,
  conn: DuckDbNamespace.AsyncDuckDBConnection,
): Promise<void> {
  // DuckDB throws if DROP VIEW runs on a TABLE or DROP TABLE runs on a VIEW; isolate each.
  try {
    await conn.query('DROP VIEW IF EXISTS data');
  } catch {
    // `data` was a TABLE rather than a VIEW
  }
  try {
    await conn.query('DROP TABLE IF EXISTS data');
  } catch {
    // `data` was already dropped
  }
  if (registeredFileName !== null) {
    const prevName = registeredFileName;
    registeredFileName = null;
    try {
      await db.dropFile(prevName);
    } catch {
      // Ignore if already dropped
    }
  }
}

function escapeSqlSingleQuotes(str: string): string {
  return str.replace(/'/g, "''");
}

function parseSummaryNumber(val: string | null): number {
  if (!val) return 0;
  const cleaned = val.replace(/%/g, '').trim();
  if (!cleaned) return 0;
  const parsed = Number.parseFloat(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatNumericSummaryStat(val: string | null): string | null {
  if (val === null || val === undefined || val === '') return null;
  const num = Number.parseFloat(val);
  if (!Number.isFinite(num)) return val;
  if (Number.isInteger(num)) return String(num);
  return Number(num.toPrecision(6)).toString();
}

async function registerJsonAsTableData(
  duckdb: DuckDbModule,
  db: DuckDbNamespace.AsyncDuckDB,
  conn: DuckDbNamespace.AsyncDuckDBConnection,
  file: File,
  virtualName: string,
): Promise<void> {
  const lowerName = file.name.trim().toLowerCase();
  const isJsonLinesExt = lowerName.endsWith('.jsonl') || lowerName.endsWith('.ndjson');

  if (!isJsonLinesExt) {
    const head = (await file.slice(0, 1024).text()).replace(/^\ufeff/, '').trimStart();
    if (head.startsWith('[')) {
      try {
        await db.registerFileHandle(
          virtualName,
          file,
          duckdb.DuckDBDataProtocol.BROWSER_FILEREADER,
          true,
        );
        registeredFileName = virtualName;
        await conn.insertJSONFromPath(virtualName, {
          name: 'data',
          create: true,
        });
        // Table `data` is now materialized inside DuckDB; release the raw file handle.
        await db.dropFile(virtualName);
        registeredFileName = null;
        return;
      } catch {
        try {
          await db.dropFile(virtualName);
        } catch {
          // ignore
        }
        registeredFileName = null;
      }
    }
  }

  // Fallback for NDJSON, columnar JSON, wrapped API payloads, or environments without FileReaderSync
  const rawText = await file.text();
  const { bytes } = normalizeJsonTextForDuckDb(rawText);
  await db.registerFileBuffer(virtualName, bytes);
  registeredFileName = virtualName;
  try {
    await conn.insertJSONFromPath(virtualName, {
      name: 'data',
      create: true,
    });
  } finally {
    try {
      await db.dropFile(virtualName);
    } catch {
      // ignore
    }
    registeredFileName = null;
  }
}

async function registerBinaryOrCsvView(
  duckdb: DuckDbModule,
  db: DuckDbNamespace.AsyncDuckDB,
  conn: DuckDbNamespace.AsyncDuckDBConnection,
  file: File,
  format: 'csv' | 'parquet',
  virtualName: string,
): Promise<void> {
  try {
    await db.registerFileHandle(
      virtualName,
      file,
      duckdb.DuckDBDataProtocol.BROWSER_FILEREADER,
      true,
    );
  } catch {
    const buffer = new Uint8Array(await file.arrayBuffer());
    await db.registerFileBuffer(virtualName, buffer);
  }
  registeredFileName = virtualName;

  const readerFn = format === 'parquet' ? 'read_parquet' : 'read_csv_auto';
  const sqlPath = escapeSqlSingleQuotes(virtualName);
  await conn.query(`CREATE VIEW data AS SELECT * FROM ${readerFn}('${sqlPath}')`);
}

/**
 * Loads a local CSV, JSON, or Parquet file into DuckDB-WASM (inside its Web Worker),
 * exposes it as SQL relation `data`, and computes column statistics via `SUMMARIZE data`.
 */
export function loadDatasetIntoDuckDb(
  file: File,
  format: DataFileFormat,
  signal?: AbortSignal,
): Promise<LoadedDatasetSummary> {
  desiredDataSession = true;
  cancelIdleTermination();

  return runSerialized(async () => {
    throwIfAborted(signal);
    try {
      const { duckdb, db, conn } = await getSession();
      throwIfAborted(signal);
      await dropExistingDataRelation(db, conn);

      const ext = format === 'parquet' ? 'parquet' : format === 'json' ? 'json' : 'csv';
      const virtualName = `localdoc_${++fileSeq}.${ext}`;

      if (format === 'json') {
        await registerJsonAsTableData(duckdb, db, conn, file, virtualName);
      } else {
        await registerBinaryOrCsvView(duckdb, db, conn, file, format, virtualName);
      }

      if (signal?.aborted) {
        await dropExistingDataRelation(db, conn);
        throwIfAborted(signal);
      }

      const summaryTable = await conn.query('SUMMARIZE data');
      if (signal?.aborted) {
        await dropExistingDataRelation(db, conn);
        throwIfAborted(signal);
      }
      const extracted = extractArrowTableRows(summaryTable, 10_000);
      const colIndexByName = new Map<string, number>();
      extracted.columns.forEach((col, idx) => colIndexByName.set(col.name, idx));

      const getField = (row: ReadonlyArray<string | null>, fieldName: string): string | null => {
        const idx = colIndexByName.get(fieldName);
        return idx !== undefined ? (row[idx] ?? null) : null;
      };

      let rowCount = 0;
      const columns: DataColumnSchema[] = [];
      const stats: ColumnStat[] = [];

      for (const row of extracted.rows) {
        const name = getField(row, 'column_name') ?? '';
        const type = getField(row, 'column_type') ?? 'VARCHAR';
        const isNumeric = isNumericSqlType(type);
        const countVal = Number.parseInt(getField(row, 'count') ?? '0', 10);
        const totalCount = Number.isFinite(countVal) && countVal >= 0 ? countVal : 0;
        if (totalCount > rowCount) {
          rowCount = totalCount;
        }

        const nullPercentage = parseSummaryNumber(getField(row, 'null_percentage'));
        const nullCount =
          totalCount > 0 ? Math.min(totalCount, Math.round((nullPercentage / 100) * totalCount)) : 0;
        const approxUnique = Math.max(0, Math.round(parseSummaryNumber(getField(row, 'approx_unique'))));

        columns.push({ name, type, isNumeric });
        stats.push({
          name,
          type,
          isNumeric,
          totalCount,
          nullCount,
          nullPercentage,
          approxUnique,
          min: getField(row, 'min'),
          max: getField(row, 'max'),
          avg: isNumeric ? formatNumericSummaryStat(getField(row, 'avg')) : null,
          std: isNumeric ? formatNumericSummaryStat(getField(row, 'std')) : null,
          median: isNumeric ? formatNumericSummaryStat(getField(row, 'q50')) : null,
        });
      }

      return {
        tableName: 'data',
        format,
        rowCount,
        columns,
        stats,
      };
    } catch (err: unknown) {
      if (isAbortError(err)) throw err;
      throw new Error(formatDuckDbError(err));
    }
  });
}

/** Fetches a single paginated slice of `data` (`LIMIT / OFFSET`) without materializing the full table. */
export function queryDatasetPage(
  offset: number,
  limit: number,
  knownColumns?: readonly DataColumnSchema[],
  signal?: AbortSignal,
): Promise<SqlQueryResult> {
  cancelIdleTermination();
  return runSerialized(async () => {
    throwIfAborted(signal);
    try {
      const { conn } = await getSession();
      throwIfAborted(signal);
      const safeLimit = Math.max(1, Math.min(1_000, Math.floor(limit)));
      const safeOffset = Math.max(0, Math.floor(offset));

      const sqlTypeMap = new Map<string, string>();
      if (knownColumns) {
        for (const col of knownColumns) {
          sqlTypeMap.set(col.name, col.type);
        }
      }

      const t0 = performance.now();
      const arrowTable = await conn.query(
        `SELECT * FROM data LIMIT ${safeLimit} OFFSET ${safeOffset}`,
      );
      const elapsedMs = Math.max(0, Math.round(performance.now() - t0));

      const extracted = extractArrowTableRows(arrowTable, safeLimit, sqlTypeMap);
      return {
        ...extracted,
        elapsedMs,
      };
    } catch (err: unknown) {
      if (isAbortError(err)) throw err;
      throw new Error(formatDuckDbError(err));
    }
  });
}

/** Executes a read-only user SQL query inside the DuckDB Web Worker and extracts bounded rows. */
export function executeReadOnlySql(
  rawSql: string,
  maxExtractedRows = 5_000,
  signal?: AbortSignal,
): Promise<SqlQueryResult> {
  cancelIdleTermination();
  return runSerialized(async () => {
    throwIfAborted(signal);
    const validatedSql = validateReadOnlySql(rawSql);
    try {
      const { conn } = await getSession();
      throwIfAborted(signal);
      const t0 = performance.now();
      const arrowTable = await conn.query(validatedSql);
      const elapsedMs = Math.max(0, Math.round(performance.now() - t0));

      const extracted = extractArrowTableRows(arrowTable, maxExtractedRows);
      return {
        ...extracted,
        elapsedMs,
      };
    } catch (err: unknown) {
      if (isAbortError(err)) throw err;
      throw new Error(formatDuckDbError(err));
    }
  });
}

async function shutdownSessionInstance(sessionPromise: Promise<DuckDbSession>): Promise<void> {
  try {
    const { db, conn, worker } = await sessionPromise;
    await dropExistingDataRelation(db, conn);
    try {
      await conn.close();
    } catch {
      /* ignore close errors */
    }
    try {
      await db.terminate();
    } catch {
      /* ignore terminate errors */
    }
    worker.terminate();
  } catch {
    /* ignore teardown errors on failed initialization */
  }
}

/** Terminates the DuckDB-WASM worker immediately, reclaiming all WASM linear memory. */
export function terminateDuckDbSession(): Promise<void> {
  desiredDataSession = false;
  cancelIdleTermination();
  if (!activeSessionPromise) return Promise.resolve();
  return runSerialized(async () => {
    if (!activeSessionPromise) return;
    const pending = activeSessionPromise;
    activeSessionPromise = null;
    registeredFileName = null;
    await shutdownSessionInstance(pending);
  });
}

/**
 * Releases the currently loaded dataset and schedules termination of the idle DuckDB Web Worker
 * if no new dataset is opened within `terminateIdleAfterMs`.
 */
export function clearLoadedDataset(
  terminateIdleAfterMs = LEAVE_DATA_MODE_IDLE_MS,
): Promise<void> {
  desiredDataSession = false;
  cancelIdleTermination();
  if (!activeSessionPromise) return Promise.resolve();

  const dropPromise = runSerialized(async () => {
    if (desiredDataSession || !activeSessionPromise) return;
    const { db, conn } = await activeSessionPromise;
    if (desiredDataSession) return;
    await dropExistingDataRelation(db, conn);
  });

  idleTerminationTimer = setTimeout(() => {
    idleTerminationTimer = null;
    if (desiredDataSession || !activeSessionPromise) return;
    void runSerialized(async () => {
      if (desiredDataSession || !activeSessionPromise) return;
      const pending = activeSessionPromise;
      activeSessionPromise = null;
      registeredFileName = null;
      await shutdownSessionInstance(pending);
    });
  }, Math.max(0, terminateIdleAfterMs));

  return dropPromise;
}
