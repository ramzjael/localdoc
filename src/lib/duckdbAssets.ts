import type { DuckDBBundles } from '@duckdb/duckdb-wasm';

/** Same-origin URLs of the DuckDB-WASM runtime bundles copied into public/duckdb/. */
export function getDuckDbBundles(): DuckDBBundles {
  const base = new URL(`${import.meta.env.BASE_URL}duckdb/`, window.location.href).href;
  return {
    mvp: {
      mainModule: `${base}duckdb-mvp.wasm`,
      mainWorker: `${base}duckdb-browser-mvp.worker.js`,
    },
    eh: {
      mainModule: `${base}duckdb-eh.wasm`,
      mainWorker: `${base}duckdb-browser-eh.worker.js`,
    },
  };
}
