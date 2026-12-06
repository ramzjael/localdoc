# LocalDoc

LocalDoc is an open-source document and data suite that runs **100% in your browser**. It
converts PDF and DOCX files into **clean, token-efficient Markdown** for LLMs and lets you
explore CSV, JSON and Parquet files with SQL through DuckDB-WASM. A lightweight **CLI** and a
**`SKILL.md`** let AI agents use the same extraction engine outside the browser.

No server, no external APIs, no accounts, no telemetry.

## Features

- **Document Mode (PDF, DOCX):** split view with the original on the left and Markdown on the
  right; GFM tables, headings, lists, two-column reading order, and repeated headers/footers
  and page numbers removed. Real BPE token counter (`cl100k_base`) with % savings versus the raw
  extracted text. Copy and download as `.md`.
- **Data Mode (CSV, JSON, Parquet):** paginated table, per-column statistics, SQL console and
  "copy result as Markdown table".
- **CLI + agent skill:** `localdoc <file.pdf|file.docx>` prints the same Markdown as the web app.

## Privacy

Everything runs locally. The web app ships every asset (pdf.js worker, DuckDB `.wasm`, fonts,
CMaps, tokenizer tables) from its own origin and enforces a Content Security Policy with
`connect-src 'self'`, which you can verify in your browser's DevTools. The CLI reads files from
disk and never touches the network.

## Getting started

Requires Node.js >= 22.13.

```bash
npm ci
npm run dev        # web app at http://localhost:5173
npm run build      # type check + production web build (dist/) + CLI build (cli/dist/)
npm test           # Playwright end-to-end suite
```

## CLI usage

The CLI reuses the browser's pure conversion engine (`src/parsers/`), so its output matches the
Markdown shown in the web app.

```bash
npm run build:cli                      # builds cli/dist/localdoc.mjs (also part of npm run build)
node cli/dist/localdoc.mjs --help
```

Optionally, `npm link` installs a global `localdoc` command from your checkout.

```text
localdoc <file.pdf|file.docx> [-o <output.md>] [--stats]
```

| Option | Description |
| ------ | ----------- |
| `-o, --output <path>` | Write Markdown to `<path>` instead of stdout (parent folders are created). |
| `-s, --stats` | Print raw vs. clean token counts and % savings (`cl100k_base`) to stderr. |
| `-h, --help` | Show help. |
| `-v, --version` | Print the version. |

Markdown is the only thing written to stdout; diagnostics, warnings and `--stats` go to stderr.

```bash
# Print Markdown to stdout
node cli/dist/localdoc.mjs report.pdf > report.md

# Write to a file and show token statistics
node cli/dist/localdoc.mjs notes.docx -o out/notes.md --stats
```

Exit codes:

| Code | Meaning |
| ---- | ------- |
| `0` | Success. |
| `1` | Conversion failed (corrupt, encrypted or unreadable file, or output not writable). |
| `2` | Usage error (bad arguments, missing file, unsupported file type). |
| `3` | No extractable text (e.g. a scanned PDF; OCR is not supported). |

The CLI covers documents only: CSV/JSON/Parquet are available in the web app's Data Mode.

## AI agent skill

[`skill/SKILL.md`](skill/SKILL.md) is a standard skill file (front matter with `name` and
`description`, plus instructions) that tells AI agents when and how to call the CLI, how to
interpret exit codes, and which privacy guarantees apply. Copy the `skill/` folder into your
agent's skills directory, or point the agent at it.

## Project structure

```text
src/parsers/    Pure conversion engine (no DOM), shared by the web workers and the CLI
src/workers/    Web Workers for PDF and DOCX processing
src/duckdb/     DuckDB-WASM integration for Data Mode
src/components/ React UI
cli/            Node.js CLI (bundled with Vite into cli/dist/localdoc.mjs)
skill/          SKILL.md for AI agents
tests/          Playwright end-to-end tests
specs/          Product requirements, architecture and plan
```

## License

[MIT](LICENSE)
