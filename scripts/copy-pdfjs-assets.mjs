// Copies the pdfjs-dist runtime assets (CMaps, standard fonts, wasm decoders) into
// public/pdfjs/ so they are served from the app's own origin (no CDN, strict CSP).
// Output is git-ignored and regenerated on every `npm run dev` / `npm run build`.
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const src = fileURLToPath(new URL('../node_modules/pdfjs-dist/', import.meta.url));
const dest = fileURLToPath(new URL('../public/pdfjs/', import.meta.url));

rmSync(dest, { recursive: true, force: true });
mkdirSync(dest, { recursive: true });
for (const dir of ['cmaps', 'standard_fonts', 'wasm']) {
  cpSync(`${src}${dir}`, `${dest}${dir}`, { recursive: true });
}
console.log('pdfjs assets copied to public/pdfjs/');
