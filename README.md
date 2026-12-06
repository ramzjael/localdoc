# LocalDoc

**100% offline document and dataset converter to clean, LLM-ready Markdown with measurable token savings.**

![100% Offline](https://img.shields.io/badge/100%25_Offline-Zero_Network-059669?style=flat-square)
![Strict CSP](https://img.shields.io/badge/CSP-Strict_%27self%27-0284c7?style=flat-square)
![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178c6?style=flat-square)
[![MIT License](https://img.shields.io/badge/License-MIT-52525b?style=flat-square)](LICENSE)

LocalDoc converts confidential **PDF** and **DOCX** documents into structured GitHub Flavored Markdown and lets you query **CSV, JSON/NDJSON, and Parquet** datasets with SQL directly in the browser—with **no backend, no external APIs, no CDN calls, and zero telemetry**. A lightweight **Node.js CLI** and an [**AI Agent Skill (`skill/SKILL.md`)**](skill/SKILL.md) run the exact same pure extraction engine outside the browser.

> **Live Demo:** _Coming soon_ <!-- Replace with deployed URL, e.g. [Open LocalDoc](https://your-domain.example) -->

<!--
  Screenshot / GIF placeholder:
  Uncomment the markup below once a capture is added (e.g. docs/localdoc-demo.gif or docs/screenshot.png).

  <p align="center">
    <img src="docs/localdoc-demo.gif" alt="LocalDoc split-view Document Mode and DuckDB-WASM Data Mode" width="960" />
  </p>
-->

---

## Key Capabilities

### Document Mode (PDF & DOCX → Clean GFM Markdown)

- **Coordinate-based PDF reconstruction (`pdfjs-dist`):** rebuilds headings from typography, paragraphs with cross-line/column dehyphenation, lists, **GFM tables**, **two-column reading order**, and strips **repeated running headers, footers, and page numbers**. Detects scanned PDFs without a text layer cleanly.
- **Semantic DOCX conversion (`mammoth` + `turndown`):** converts Word documents into clean GFM Markdown (headings, lists, colspan/rowspan tables, code blocks, links) while omitting inline base64 image bloat in favor of concise alt-text placeholders.
- **Split-view inspection:** virtualized on-demand PDF canvas preview or sanitized DOCX preview on the left; **Source** / **Preview** Markdown toggle on the right, sanitized with **DOMPurify** before touching the DOM.
- **Offline BPE token counter (`cl100k_base`):** measures raw extracted tokens vs. clean Markdown tokens and displays the exact **token savings percentage**, with one-click **Copy Markdown** and **Download `.md`**.

### Data Mode (CSV, JSON/NDJSON & Parquet via DuckDB-WASM)

- **100% local analytical SQL:** loads `.csv`/`.tsv`, `.json`/`.jsonl`/`.ndjson`, and `.parquet` files into an in-browser **DuckDB-WASM (`1.28.0`)** worker as table `data`, using locally bundled `.wasm` assets with zero remote extension downloads.
- **Instant dataset profiling:** paginated `data` table view alongside per-column statistics powered by `SUMMARIZE data` (types, null counts, distinct approximations, min/max, and numeric averages).
- **Read-only SQL console & Markdown export:** run `SELECT`, `WITH`, `SUMMARIZE`, `DESCRIBE`, `SHOW`, or `EXPLAIN` queries (`INSERT`/`UPDATE`/`DROP`/`INSTALL`/`LOAD` are blocked) and copy or download results as **GFM Markdown tables** with configurable row limits (`10`–`500` rows) to protect LLM context windows.

### CLI & AI Agent Skill

- **Shared pure parser engine:** `cli/` runs the exact same DOM-free parsers in `src/parsers/` and BPE token counter in `src/utils/tokens.ts` as the web app, guaranteeing byte-for-byte Markdown parity.
- **Pipeline-safe I/O:** clean Markdown is written exclusively to `stdout` (or `-o <output.md>`); diagnostics, warnings, and `--stats` always go to `stderr`.
- **Ready-to-install agent skill:** [`skill/SKILL.md`](skill/SKILL.md) provides YAML front-matter (`name`, `description`), invocation patterns, exit-code handling, offline guarantees, and prompt-injection safety rules for AI coding agents.

---

## Privacy & Security

- **Zero external network requests:** every runtime asset—`pdf.js` worker, CMaps, standard fonts, WASM decoders, DuckDB-WASM `mvp`/`eh` bundles, and `cl100k_base` BPE tables—is copied locally at build time and served from the same origin (`'self'`).
- **Strict Content Security Policy:** enforced in `index.html` (`default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'none'`), continuously verified by Playwright network and CSP violation monitors.
- **Off-main-thread & low-memory execution:** PDFs (processed in 15-page batches with `page.cleanup()` between batches for 8 GB RAM machines), DOCX files, and DuckDB queries run in dedicated Web Workers using `Transferable` buffers and instant worker cancellation on file switch.
- **Defense-in-depth HTML sanitization:** all rendered Markdown and DOCX HTML previews pass through `DOMPurify`, stripping scripts, event handlers, `javascript:`/`data:` links, style injection, and external image beacons.
- **Pure parser core:** `src/parsers/` has zero DOM, Worker, or React dependencies, enabling direct reuse in Node.js and verifiable offline execution (`node --permission --allow-fs-read='*'`, without `--allow-net`).

---

## Quick Start

### Prerequisites

- **Node.js `>= 22.13.0`** (required by `pdfjs-dist` v6) and **npm**.

### Install & Run Web App

```bash
# Install locked dependencies
npm ci

# Start local dev server (predev copies local pdf.js and DuckDB-WASM assets to public/)
npm run dev

# Type-check, build production web app (dist/) and Node CLI (cli/dist/localdoc.mjs)
npm run build

# Preview the production web build locally
npm run preview
```

### Run End-to-End Tests

```bash
# Run full Playwright E2E suite (Document Mode, Data Mode, CSP/offline, XSS, memory, CLI parity)
npm test

# Open interactive Playwright UI runner
npm run test:ui
```

### Use the CLI

Build the CLI bundle (included automatically in `npm run build`, or standalone via `npm run build:cli`):

```bash
npm run build:cli
node cli/dist/localdoc.mjs --help
```

> Optional: run `npm link` from the repository root to expose `localdoc` globally on your `PATH`.

```text
Usage:
  localdoc <file.pdf|file.docx> [-o <output.md>] [--stats]
  localdoc --help
  localdoc --version
```

```bash
# Stream clean Markdown to stdout
node cli/dist/localdoc.mjs report.pdf > report.md

# Write Markdown to a file and print cl100k_base BPE token savings to stderr
node cli/dist/localdoc.mjs notes.docx -o out/notes.md --stats
```

| Exit Code | Meaning |
| :-------: | ------- |
| `0` | Success (clean Markdown written to `stdout` or `--output`). |
| `1` | Conversion or output write failure (corrupt, password-protected, or unreadable file). |
| `2` | Usage error (invalid flags, missing file, or unsupported format such as `.csv`/`.doc`). |
| `3` | No extractable text found (e.g. scanned/image-only PDF; OCR is out of scope). |

For AI agent integration instructions and automated workflows, see [`skill/SKILL.md`](skill/SKILL.md).

---

## Architecture & Stack

| Layer | Technology | Role |
| ----- | ---------- | ---- |
| Build & Bundler | **Vite 8** | Web app bundler, ES module Web Workers, and SSR bundler for `cli/dist/localdoc.mjs`. |
| UI & Styling | **React 19 + Tailwind CSS 4** | Split-view interface, virtualized previews, dark/light theme, keyboard-accessible controls. |
| Language | **TypeScript (`strict: true`)** | Strict typing across UI, workers, pure parsers, CLI, and Playwright specs (`tsc --noEmit`). |
| PDF Engine | **`pdfjs-dist` 6** | Batched text/coordinate extraction and on-demand canvas rendering (`legacy` build in Node CLI). |
| DOCX Engine | **`mammoth` + `turndown` (`gfm`)** | Semantic OOXML → HTML → token-efficient GitHub Flavored Markdown over a pure HTML AST. |
| Data Engine | **`@duckdb/duckdb-wasm` (`1.28.0`)** | Local in-browser SQL, `SUMMARIZE` profiling, and GFM table export over CSV, JSON, and Parquet. |
| Tokenizer | **`gpt-tokenizer` (`cl100k_base`)** | Pure-JS offline BPE token counting and raw-vs-clean compression metrics. |
| Sanitization | **`marked` + `dompurify`** | GFM rendering and strict anti-XSS HTML sanitization before DOM insertion. |
| CLI | **Node.js ESM (`node:util` `parseArgs`)** | Zero-extra-dependency CLI reusing `src/parsers/` and `src/utils/tokens.ts`. |
| Verification | **`@playwright/test`** | End-to-end functional, offline/CSP, XSS, memory, and CLI-vs-web parity tests. |

```text
localdoc/
├── src/
│   ├── parsers/       # Pure DOM-free PDF & DOCX → GFM Markdown engine (shared with CLI)
│   ├── workers/       # Typed Web Workers (PDF batched extraction, DOCX conversion)
│   ├── duckdb/        # Local DuckDB-WASM initialization, read-only SQL guard, Arrow formatting
│   ├── components/    # Split-view React UI (Document Mode & Data Mode)
│   └── utils/         # Offline BPE token counter, DOMPurify sanitizer, file detection, export
├── cli/               # Node.js ESM CLI (`npm run build:cli` → cli/dist/localdoc.mjs)
├── skill/SKILL.md     # Standard AI agent skill definition and CLI usage guide
├── tests/             # Playwright E2E test suite
├── corpus/            # Read-only evaluation corpus
└── specs/             # Product requirements (PRD), architecture, and implementation plan
```

---

## License

Released under the [MIT License](LICENSE). Copyright (c) 2026 LocalDoc contributors.
