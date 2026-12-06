// Copies the @duckdb/duckdb-wasm browser runtime bundles (.wasm binaries and Web Workers)
// into public/duckdb/ so they are served from the app's own origin (100% offline, zero CDN, strict CSP).
// Output is git-ignored and regenerated automatically on `npm run dev` and `npm run build`.
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const src = fileURLToPath(new URL('../node_modules/@duckdb/duckdb-wasm/dist/', import.meta.url));
const dest = fileURLToPath(new URL('../public/duckdb/', import.meta.url));

const RUNTIME_FILES = [
  'duckdb-mvp.wasm',
  'duckdb-browser-mvp.worker.js',
  'duckdb-eh.wasm',
  'duckdb-browser-eh.worker.js',
];

rmSync(dest, { recursive: true, force: true });
mkdirSync(dest, { recursive: true });

for (const file of RUNTIME_FILES) {
  cpSync(`${src}${file}`, `${dest}${file}`);
}

console.log('duckdb-wasm assets copied to public/duckdb/');
