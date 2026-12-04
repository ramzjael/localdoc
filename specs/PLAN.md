# LocalDoc — Plan de la v1.0

La v1.0 se divide en **exactamente 7 tareas** pequeñas, atómicas y **verificables visualmente
en el navegador**. Se ejecutan en orden; cada una parte del estado de la anterior.

**Definición de terminado (todas las tareas)** — ver [`AGENTS.md`](../AGENTS.md) §7:

- [ ] `npx tsc --noEmit` sin errores.
- [ ] `npm run build` sin errores.
- [ ] Criterios de aceptación de la tarea comprobados en el navegador (`npm run dev`).
- [ ] Pestaña *Network* de DevTools: sin peticiones a orígenes externos.
- [ ] `corpus/` intacto (`git status corpus/` limpio).
- [ ] Commit con mensaje *Conventional Commits*.

---

## Tarea 1 — Esqueleto de la aplicación

**Objetivo:** Vite + React + TypeScript estricto + Tailwind con la interfaz base.

**Incluye:**
- Proyecto Vite (plantilla React + TS), `tsconfig` con `strict: true`, Tailwind configurado.
- Layout de **pantalla dividida**: panel izquierdo (original) y derecho (Markdown).
- Indicador **"100 % Local / Offline"** visible en la cabecera.
- **Zona de arrastrar y soltar** + botón de selección de archivo. Al soltar un archivo se
  muestran nombre, tipo y tamaño (**sin procesamiento real**).
- Estructura de carpetas de `src/` según `ARCHITECTURE.md`.
- Meta CSP inicial restrictiva en `index.html`.

**Verificación visual:** abrir `npm run dev`, ver las dos columnas, el indicador offline,
arrastrar un archivo y ver sus datos básicos.

---

## Tarea 2 — Motor de lectura PDF en Web Worker

**Objetivo:** leer PDFs sin bloquear la UI.

**Incluye:**
- `pdfjs-dist` con su worker **empaquetado localmente** (sin CDN).
- `src/workers/pdf.worker.ts` + `protocol.ts` con mensajes tipados.
- Procesamiento **por lotes de 10–20 páginas** con `page.cleanup()` entre lotes y
  mensajes de progreso.
- **Vista previa del PDF** a la izquierda (render de páginas bajo demanda).
- Panel derecho: texto bruto extraído (provisional) y barra de progreso "página X de N".
- Aviso si el PDF no tiene capa de texto.

**Verificación visual:** cargar un PDF grande de `corpus/`; la UI sigue respondiendo
(scroll, clics) mientras avanza la barra de progreso; las páginas se ven a la izquierda.

---

## Tarea 3 — Reconstructor de coordenadas a Markdown

**Objetivo:** Markdown limpio y optimizado en tokens.

**Incluye:**
- `src/parsers/pdf/`: agrupación en líneas y bloques, títulos por tamaño de fuente,
  listas, **tablas GFM**, lectura en orden de **doble columna**, **eliminación de
  encabezados/pies repetidos** y números de página.
- Motor puro (sin DOM) reutilizable por la CLI.
- **Contador real de tokens** (tokenizador BPE local) del Markdown y **% de ahorro**
  frente al texto bruto.
- Botones **Copiar** y **Descargar .md**.
- Panel derecho con alternancia vista renderizada / fuente Markdown.

**Verificación visual:** cargar un PDF de `corpus/` con tablas y doble columna; las tablas
aparecen como tablas, el texto se lee en orden, no hay encabezados repetidos; el contador
muestra tokens y % de ahorro; copiar y descargar funcionan.

---

## Tarea 4 — Soporte DOCX

**Objetivo:** DOCX en el mismo flujo que PDF.

**Incluye:**
- `mammoth` → HTML → Markdown GFM (`src/parsers/docx/`).
- Vista previa izquierda del HTML **sanitizado**.
- Mismo panel derecho: Markdown, contador de tokens, % de ahorro, Copiar y Descargar .md.
- Detección automática del tipo de archivo en la zona de soltar.

**Verificación visual:** cargar un DOCX de `corpus/` con títulos, listas y tablas; ver la
vista previa a la izquierda y el Markdown correcto a la derecha.

---

## Tarea 5 — Modo Datos con DuckDB-WASM

**Objetivo:** explorar y consultar CSV, JSON y Parquet localmente.

**Incluye:**
- `@duckdb/duckdb-wasm` en worker con bundles `.wasm` **servidos localmente**.
- Al soltar CSV/JSON/Parquet se activa el Modo Datos; el archivo se expone como tabla `data`.
- **Vista tabla** paginada o virtualizada.
- **Estadísticas por columna** (tipo, nulos, distintos, mín/máx, media).
- **Consola SQL** con resultados y mensajes de error legibles.
- Botón **"Copiar resultado como tabla Markdown"** (con límite de filas).

**Verificación visual:** cargar un CSV y un Parquet de `corpus/`; ver la tabla y las
estadísticas; ejecutar `SELECT ... GROUP BY ...`; copiar el resultado y pegarlo como
tabla Markdown válida.

---

## Tarea 6 — Pruebas, seguridad y memoria

**Objetivo:** calidad verificable de forma automática.

**Incluye:**
- `@playwright/test` con specs en `tests/` que **leen** de `corpus/` (nunca escriben):
  PDF, DOCX, CSV/JSON/Parquet, contador de tokens, copiar/descargar.
- Test de **privacidad**: falla si hay peticiones a orígenes distintos del propio.
- **Sanitización anti-XSS** de todas las vistas previas (DOMPurify), con test de payloads
  maliciosos (`<script>`, `onerror`, `javascript:`).
- **Optimización de memoria**: revisión de liberación entre lotes, cancelación al cambiar
  de archivo, terminación de workers inactivos.
- Script `npm test`.

**Verificación visual:** `npx playwright test --ui` muestra todos los tests en verde; el
informe HTML de Playwright se abre en el navegador.

---

## Tarea 7 — CLI y SKILL.md

**Objetivo:** que agentes de IA usen el mismo motor fuera del navegador.

**Incluye:**
- `cli/` en Node.js (ESM, TS) que reutiliza `src/parsers/`:
  `localdoc <archivo.pdf|docx> [-o salida.md] [--stats]`.
- Salida por stdout por defecto; `--stats` imprime tokens y % de ahorro.
- Entrada `bin` en `package.json` y script de build de la CLI.
- `skill/SKILL.md` estándar (front-matter `name` y `description` + instrucciones de uso,
  ejemplos y garantías de privacidad).
- Sección de uso en el README.

**Verificación visual:** ejecutar la CLI sobre un PDF de `corpus/` y comparar su salida con
el Markdown mostrado por la web (deben coincidir); abrir el `.md` generado en el navegador
o editor y comprobar tablas y estructura.
