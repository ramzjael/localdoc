import { chmod } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

/**
 * Builds the Node.js CLI (`cli/index.ts`) into a single ESM file, `cli/dist/localdoc.mjs`.
 * Vite's SSR mode bundles the TypeScript sources (cli/ + src/parsers/ + src/utils/) and keeps
 * npm dependencies (pdfjs-dist, mammoth, turndown, gpt-tokenizer) external, resolved from
 * node_modules at runtime. No extra build tooling or dependencies are needed.
 */
const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const outDir = 'cli/dist';
const entryFileName = 'localdoc.mjs';

/** Marks the bundled CLI as executable so `./cli/dist/localdoc.mjs` runs directly. */
function makeExecutable(): Plugin {
  return {
    name: 'localdoc-cli-executable',
    apply: 'build',
    async writeBundle() {
      await chmod(join(projectRoot, outDir, entryFileName), 0o755);
    },
  };
}

export default defineConfig({
  root: projectRoot,
  plugins: [makeExecutable()],
  publicDir: false,
  logLevel: 'warn',
  ssr: {
    target: 'node',
  },
  build: {
    ssr: 'cli/index.ts',
    outDir,
    emptyOutDir: true,
    copyPublicDir: false,
    target: 'node22',
    minify: false,
    sourcemap: false,
    rolldownOptions: {
      output: {
        format: 'es',
        entryFileNames: entryFileName,
        banner: '#!/usr/bin/env node',
      },
    },
  },
});
