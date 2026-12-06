import { useCallback, useEffect, useRef, useState } from 'react';
import {
  clearLoadedDataset,
  executeReadOnlySql,
  loadDatasetIntoDuckDb,
  queryDatasetPage,
  type DataFileFormat,
  type LoadedDatasetSummary,
  type SqlQueryResult,
} from '../duckdb';

export type DataPageSize = 50 | 100 | 250;

export const DEFAULT_SQL_QUERY = 'SELECT * FROM data LIMIT 50;';

export interface DataModeState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  summary: LoadedDatasetSummary | null;
  loadError: string | null;

  // Paginated dataset browser (`SELECT * FROM data LIMIT ... OFFSET ...`)
  page: number;
  pageSize: DataPageSize;
  tablePage: SqlQueryResult | null;
  tableLoading: boolean;
  tableError: string | null;
  setPage: (page: number) => void;
  setPageSize: (size: DataPageSize) => void;

  // Interactive SQL console
  sqlText: string;
  setSqlText: (sql: string) => void;
  queryStatus: 'idle' | 'running' | 'done' | 'error';
  queryResult: SqlQueryResult | null;
  queryError: string | null;
  runQuery: (overrideSql?: string) => Promise<void>;
}

export function useDataMode(file: File | null, format: DataFileFormat | null): DataModeState {
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [summary, setSummary] = useState<LoadedDatasetSummary | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [page, setPageState] = useState(0);
  const [pageSize, setPageSizeState] = useState<DataPageSize>(50);
  const [tablePage, setTablePage] = useState<SqlQueryResult | null>(null);
  const [tableLoading, setTableLoading] = useState(false);
  const [tableError, setTableError] = useState<string | null>(null);

  const [sqlText, setSqlText] = useState(DEFAULT_SQL_QUERY);
  const [queryStatus, setQueryStatus] = useState<'idle' | 'running' | 'done' | 'error'>('idle');
  const [queryResult, setQueryResult] = useState<SqlQueryResult | null>(null);
  const [queryError, setQueryError] = useState<string | null>(null);

  const datasetVersionRef = useRef(0);
  const pageReqVersionRef = useRef(0);
  const queryReqVersionRef = useRef(0);

  // Load dataset into DuckDB-WASM worker whenever `file` / `format` changes
  useEffect(() => {
    const version = ++datasetVersionRef.current;

    if (!file || !format) {
      setStatus('idle');
      setSummary(null);
      setLoadError(null);
      setPageState(0);
      setTablePage(null);
      setTableLoading(false);
      setTableError(null);
      setSqlText(DEFAULT_SQL_QUERY);
      setQueryStatus('idle');
      setQueryResult(null);
      setQueryError(null);
      void clearLoadedDataset();
      return;
    }

    const abortController = new AbortController();
    const { signal } = abortController;

    setStatus('loading');
    setSummary(null);
    setLoadError(null);
    setPageState(0);
    setPageSizeState(50);
    setTablePage(null);
    setTableLoading(true);
    setTableError(null);
    setSqlText(DEFAULT_SQL_QUERY);
    setQueryStatus('running');
    setQueryResult(null);
    setQueryError(null);

    void (async () => {
      try {
        const loadedSummary = await loadDatasetIntoDuckDb(file, format, signal);
        if (datasetVersionRef.current !== version || signal.aborted) return;

        const firstSlice = await queryDatasetPage(0, 50, loadedSummary.columns, signal);
        if (datasetVersionRef.current !== version || signal.aborted) return;

        setSummary(loadedSummary);
        setTablePage(firstSlice);
        setTableLoading(false);
        setQueryResult(firstSlice);
        setQueryStatus('done');
        setStatus('ready');
      } catch (err: unknown) {
        if (datasetVersionRef.current !== version || signal.aborted) return;
        const message = err instanceof Error ? err.message : 'Failed to load dataset';
        setLoadError(message);
        setTableLoading(false);
        setQueryStatus('idle');
        setStatus('error');
      }
    })();

    return () => {
      abortController.abort();
    };
  }, [file, format]);

  useEffect(() => {
    return () => {
      void clearLoadedDataset();
    };
  }, []);

  const fetchSlice = useCallback(
    async (nextPage: number, nextSize: DataPageSize, currentSummary: LoadedDatasetSummary) => {
      const reqId = ++pageReqVersionRef.current;
      const activeDatasetVersion = datasetVersionRef.current;
      setTableLoading(true);
      setTableError(null);
      try {
        const slice = await queryDatasetPage(
          nextPage * nextSize,
          nextSize,
          currentSummary.columns,
        );
        if (
          datasetVersionRef.current !== activeDatasetVersion ||
          pageReqVersionRef.current !== reqId
        ) {
          return;
        }
        setTablePage(slice);
        setTableLoading(false);
      } catch (err: unknown) {
        if (
          datasetVersionRef.current !== activeDatasetVersion ||
          pageReqVersionRef.current !== reqId
        ) {
          return;
        }
        setTableError(err instanceof Error ? err.message : 'Failed to load table page');
        setTableLoading(false);
      }
    },
    [],
  );

  const setPage = useCallback(
    (nextPage: number) => {
      if (!summary) return;
      const totalPages = Math.max(1, Math.ceil(summary.rowCount / pageSize));
      const clamped = Math.max(0, Math.min(totalPages - 1, Math.floor(nextPage)));
      setPageState(clamped);
      void fetchSlice(clamped, pageSize, summary);
    },
    [summary, pageSize, fetchSlice],
  );

  const setPageSize = useCallback(
    (nextSize: DataPageSize) => {
      setPageSizeState(nextSize);
      setPageState(0);
      if (!summary) return;
      void fetchSlice(0, nextSize, summary);
    },
    [summary, fetchSlice],
  );

  const runQuery = useCallback(
    async (overrideSql?: string) => {
      const targetSql = overrideSql !== undefined ? overrideSql : sqlText;
      if (overrideSql !== undefined) {
        setSqlText(overrideSql);
      }
      const reqId = ++queryReqVersionRef.current;
      const activeDatasetVersion = datasetVersionRef.current;

      setQueryStatus('running');
      setQueryError(null);

      try {
        const res = await executeReadOnlySql(targetSql, 5_000);
        if (
          datasetVersionRef.current !== activeDatasetVersion ||
          queryReqVersionRef.current !== reqId
        ) {
          return;
        }
        setQueryResult(res);
        setQueryStatus('done');
      } catch (err: unknown) {
        if (
          datasetVersionRef.current !== activeDatasetVersion ||
          queryReqVersionRef.current !== reqId
        ) {
          return;
        }
        setQueryError(err instanceof Error ? err.message : 'SQL query failed');
        setQueryStatus('error');
      }
    },
    [sqlText],
  );

  return {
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
    sqlText,
    setSqlText,
    queryStatus,
    queryResult,
    queryError,
    runQuery,
  };
}
