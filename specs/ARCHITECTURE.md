# LocalDoc — Arquitectura

> Este documento **fija** el stack de la v1.0. Cualquier cambio requiere actualizarlo en el
> mismo commit y justificarlo según las reglas de [`AGENTS.md`](../AGENTS.md).

## 1. Principios

1. **100 % cliente.** La app es un conjunto de archivos estáticos. No hay backend.
   Todos los assets pesados (worker de pdf.js, `.wasm` de DuckDB, CMaps, fuentes estándar,
   tablas BPE del tokenizador) se **empaquetan y sirven desde el mismo origen**; nunca CDN.
2. **El hilo principal solo pinta UI.** Parsing de PDF y consultas SQL viven en Web Workers.
3. **Motor puro y reutilizable.** La lógica de conversión (`src/parsers/`) no depende del DOM
   ni de React, de modo que la CLI de Node la reutiliza sin cambios.
4. **Procesamiento incremental por lotes** de 10–20 páginas con liberación de memoria entre
   lotes (objetivo: equipos de 8 GB).
5. **Privacidad verificable.** CSP restrictiva (`default-src 'self'; connect-src 'self';
   worker-src 'self' blob:; script-src 'self' 'wasm-unsafe-eval'`, ajustada a lo mínimo
   necesario) y test automático que falla si hay peticiones a otros orígenes.

## 2. Stack fijado

### 2.1 Núcleo

| Capa | Tecnología | Uso |
| ---- | ---------- | --- |
| Build / dev server | **Vite** | Bundling, workers (`new Worker(new URL(...), { type: 'module' })`), assets `?url`. |
| UI | **React** | Componentes de interfaz. |
| Lenguaje | **TypeScript** (`strict: true`) | Todo el código de app, workers, parsers y CLI. |
| Estilos | **Tailwind CSS** | Estilos utilitarios; sin librerías de componentes pesadas. |
| PDF | **pdfjs-dist** | Render de vista previa y extracción de `TextContent` con coordenadas (`transform`, `width`, `height`, `fontName`) en Web Worker. |
| DOCX | **mammoth** | DOCX → HTML semántico → Markdown. |
| Datos | **@duckdb/duckdb-wasm** (`1.28.0`) | SQL local sobre CSV, JSON y Parquet (bundles `mvp`/`eh` copiados a `public/duckdb/` y cargados con `selectBundle` desde el propio origen, con soporte Parquet/CSV/JSON estático en WASM y 0 descargas remotas de extensiones). |

### 2.2 Dependencias complementarias previstas

Se instalarán **solo en la tarea que las necesite**, tras verificar su existencia con
`npm view` (regla 4 de `AGENTS.md`):

| Paquete | Tarea | Motivo |
| ------- | ----- | ------ |
| `gpt-tokenizer` | 3 | Contador real de tokens BPE totalmente offline en JS puro (MIT, sin WASM ni red). Se importa únicamente `gpt-tokenizer/encoding/cl100k_base` para evitar bloat del bundle. |
| `marked` | 3 | Renderizado GFM ligero (MIT, 0 dependencias, ~40 KB min, sin llamadas de red) para la vista previa renderizada de Markdown antes de sanitizar con DOMPurify. |
| `turndown` + `turndown-plugin-gfm` | 4 | HTML de mammoth → Markdown con tablas GFM. |
| `dompurify` | 3/4/6 | Sanitización anti-XSS de vistas previas HTML (Markdown renderizado y DOCX). |
| `@playwright/test` | 6 | Pruebas end-to-end contra `corpus/`. |
| `commander` (opcional) | 7 | Parsing de argumentos de la CLI (alternativa: `node:util` `parseArgs`, sin dependencia). |

Dependencias de desarrollo estándar admitidas: `typescript`, `@vitejs/plugin-react`,
`tailwindcss` (+ su integración oficial con Vite/PostCSS), `eslint` y `@types/*` necesarios.

## 3. Estructura de carpetas

```text
localdoc/
├── AGENTS.md                 # Reglas obligatorias para agentes
├── LICENSE                   # MIT
├── specs/                    # PRD, arquitectura y plan
├── corpus/                   # Documentos de evaluación — SOLO LECTURA
├── benchmark/                # Scripts de benchmark (resultados en benchmark/results/, ignorado)
├── public/                   # Assets estáticos copiados tal cual (si se necesitan)
├── src/
│   ├── main.tsx              # Punto de entrada React
│   ├── App.tsx               # Layout de pantalla dividida y enrutado Documento/Datos
│   ├── components/           # UI React (DropZone, SplitView, PdfPreview, MarkdownPane,
│   │                         #   TokenCounter, OfflineBadge, DataTable, ColumnStats, SqlConsole…)
│   ├── workers/              # Entradas de Web Workers
│   │   ├── pdf.worker.ts     #   Carga PDF, extrae lotes de 10–20 páginas, emite progreso
│   │   └── protocol.ts       #   Tipos de mensajes main ⇄ worker (uniones discriminadas)
│   ├── parsers/              # Motor puro, sin DOM ni React (reutilizado por la CLI)
│   │   ├── pdf/
│   │   │   ├── extract.ts    #   TextContent → TextItem[] normalizados (x, y, w, h, font)
│   │   │   ├── layout.ts     #   Líneas, bloques, detección de columnas dobles
│   │   │   ├── tables.ts     #   Detección de rejillas/alineaciones → tablas GFM
│   │   │   ├── headers.ts    #   Detección y filtrado de encabezados/pies repetidos
│   │   │   └── toMarkdown.ts #   Ensamblado final del Markdown
│   │   ├── docx/
│   │   │   └── toMarkdown.ts #   mammoth → HTML → Markdown
│   │   └── types.ts          #   Tipos compartidos del motor
│   ├── duckdb/               # Inicialización de DuckDB-WASM, registro de archivos,
│   │                         #   consultas, estadísticas por columna, resultado → Markdown
│   ├── utils/                # Tokens y % de ahorro, sanitización, descarga, portapapeles,
│   │                         #   formato de tablas Markdown, detección de tipo de archivo
│   └── styles/               # Entrada de Tailwind
├── cli/                      # CLI Node.js (importa src/parsers/)
│   ├── index.ts              #   Entrada: E/S, códigos de salida, --stats
│   ├── args.ts               #   Parsing de argumentos con node:util parseArgs + texto de --help
│   ├── convert.ts            #   PDF (pdfjs-dist legacy) / DOCX → Markdown con el motor compartido
│   └── vite.config.ts        #   Build SSR de Vite → cli/dist/localdoc.mjs (ignorado por Git)
├── skill/
│   └── SKILL.md              # Skill para agentes de IA
├── tests/                    # Specs de Playwright (leen de corpus/)
├── index.html
├── vite.config.ts
├── tsconfig.json
└── package.json
```

## 4. Flujos principales

### 4.1 PDF → Markdown

```mermaid
sequenceDiagram
    participant UI as Hilo principal (React)
    participant W as pdf.worker.ts
    participant P as parsers/pdf
    UI->>W: open { buffer (Transferable) }
    W-->>UI: meta { numPages }
    loop Lotes de 10–20 páginas
        W->>W: getPage() + getTextContent()
        W->>P: TextItem[] del lote
        P-->>W: bloques/tablas del lote
        W->>W: page.cleanup(), liberar referencias
        W-->>UI: progress { done, total } + markdown parcial
    end
    W->>P: filtrar encabezados/pies repetidos y ensamblar Markdown
    W->>W: contar tokens BPE (raw vs limpio) y % de ahorro
    W-->>UI: result { markdown, tokenStats }
```

- El filtrado de encabezados/pies requiere ver varias páginas: se conservan firmas ligeras
  (texto normalizado + banda vertical) por página, no los items completos.
- La vista previa izquierda renderiza páginas bajo demanda (solo las visibles).

### 4.2 DOCX → Markdown

`ArrayBuffer` → `mammoth.convertToHtml` → HTML sanitizado (vista previa izquierda) →
conversión a Markdown GFM (panel derecho) → mismo contador de tokens y acciones.

### 4.3 Modo Datos

`File` → `db.registerFileHandle` (`BROWSER_FILEREADER`) / `registerFileBuffer` → tabla/vista `data` (`read_csv_auto`, `read_parquet` o `insertJSONFromPath`) → consultas paginadas (`LIMIT/OFFSET`) → estadísticas (`SUMMARIZE data`) → resultado → tabla Markdown GFM con límite configurable de filas. La CSP mantiene `script-src 'self' 'wasm-unsafe-eval'` y `connect-src 'self'` sin relajaciones adicionales.

## 5. Protocolo de workers

- Mensajes tipados como **uniones discriminadas** (`{ type: 'progress', ... }`) definidos en
  `src/workers/protocol.ts`, compartidos por emisor y receptor. Sin `any`.
- Buffers transferidos (`postMessage(msg, [buffer])`), no copiados.
- Soporte de cancelación (`{ type: 'cancel' }`) al cargar un archivo nuevo.

## 6. Tokens y % de ahorro

- `tokensRaw` = tokens del texto bruto concatenado extraído (sin limpieza).
- `tokensClean` = tokens del Markdown final.
- `ahorro % = (tokensRaw − tokensClean) / tokensRaw × 100` (puede ser negativo; se muestra tal cual).
- El tokenizador indica su codificación en la UI (p. ej. `o200k_base`).

## 7. Seguridad

- HTML de mammoth y Markdown renderizado pasan por sanitización (DOMPurify) antes del DOM.
- pdf.js con `isEvalSupported: false`.
- Sin `dangerouslySetInnerHTML` sin sanitizar. Enlaces externos del documento con
  `rel="noopener noreferrer"` y sin precarga.

## 8. CLI

- Node.js ≥ 22.13 (mínimo exigido por `pdfjs-dist` 6, ver su campo `engines`), ESM. Importa
  `src/parsers/` y usa la build *legacy* de `pdfjs-dist` para Node, cargada de forma diferida
  y ejecutada en el propio proceso (sin worker por URL ni `fetch`); CMaps, fuentes estándar y
  `.wasm` se leen del disco desde `node_modules/pdfjs-dist/`.
- Uso previsto: `localdoc <archivo.pdf|docx> [-o salida.md] [--stats]`.
- El bucle por lotes de páginas vive en `src/parsers/pdf/document.ts`
  (`reconstructPdfDocument`, tipos estructurales sin dependencia de `pdfjs-dist`) y lo comparten
  `pdf.worker.ts` y la CLI, de modo que ambos generan exactamente el mismo Markdown.
- Argumentos con `node:util` `parseArgs` (sin dependencia nueva; no se usa `commander`).
- Build: `npm run build:cli` (incluido en `npm run build`) empaqueta `cli/` + `src/` con Vite
  en modo SSR en un único `cli/dist/localdoc.mjs` ejecutable; las dependencias npm quedan
  externas y se resuelven desde `node_modules`. Entrada `bin` → `localdoc`.
- stdout contiene solo el Markdown; errores, avisos y `--stats` van a stderr. Códigos de
  salida: `0` éxito, `1` fallo de conversión, `2` error de uso / tipo no soportado,
  `3` sin texto extraíble (PDF escaneado).
- Offline: sin red, sin telemetría (verificable con
  `node --permission --allow-fs-read='*' cli/dist/localdoc.mjs <archivo>`, sin `--allow-net`).
  El test `tests/cli-parity.spec.ts` valida que CLI y web producen el mismo Markdown.
- `skill/SKILL.md` documenta para agentes de IA cuándo y cómo invocar la CLI.
