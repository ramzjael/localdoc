# LocalDoc — Product Requirements Document (PRD)

| Campo    | Valor                                  |
| -------- | -------------------------------------- |
| Producto | LocalDoc                               |
| Versión  | v1.0                                   |
| Estado   | Especificación inicial                 |
| Licencia | MIT                                    |
| Fecha    | 2026-12                                |

## 1. Resumen

LocalDoc es una **suite documental y de datos open-source que se ejecuta 100 % en el
navegador**. Convierte PDF y DOCX en **Markdown limpio y optimizado en tokens** para
alimentar LLMs, y ofrece un **modo datos** con DuckDB-WASM para explorar y consultar con SQL
archivos CSV, JSON y Parquet. Se acompaña de una **CLI ligera** y un archivo **`SKILL.md`**
para que agentes de IA usen el mismo motor de extracción.

Sin servidor, sin llamadas a APIs externas, sin cuentas de usuario.

## 2. Problema

1. Quien trabaja con LLMs necesita pasarles documentos, pero las herramientas online de
   conversión obligan a **subir archivos confidenciales** a terceros.
2. Los extractores ingenuos de PDF **destrozan las tablas**, mezclan columnas dobles y
   repiten encabezados/pies de página en cada hoja, lo que **degrada la calidad** y
   **desperdicia tokens** (coste y ventana de contexto).
3. Explorar un CSV/Parquet para pegarlo en un prompt exige herramientas pesadas
   (Python, Excel, bases de datos) o, de nuevo, subirlo a la nube.

## 3. Objetivo y propuesta de valor

**Objetivo:** ser la forma más rápida, privada y fiable de convertir documentos y datos en
contexto de alta calidad para LLMs.

| Pilar | Qué significa | Cómo se verifica |
| ----- | ------------- | ---------------- |
| **Privacidad offline verificable** | Ningún byte del usuario sale del equipo. | CSP con `connect-src 'self'`; pestaña *Network* de DevTools sin peticiones tras cargar la app; funciona con la red desconectada; código abierto auditable. |
| **Tablas intactas** | Las tablas del documento se reconstruyen como tablas Markdown (GFM) con filas y columnas correctas; la doble columna se lee en orden; encabezados/pies repetidos se eliminan. | Tests automáticos contra documentos de `corpus/` con salidas de referencia. |
| **Ahorro medible de tokens** | Se muestra el número real de tokens del Markdown resultante y el % de ahorro frente al texto bruto extraído. | Contador con tokenizador real (BPE) empaquetado localmente; benchmark reproducible en `benchmark/`. |

### Usuarios objetivo

- Desarrolladores y usuarios avanzados de LLMs que preparan contexto (RAG, prompts, agentes).
- Profesionales con documentos sensibles (legal, salud, finanzas, administración pública).
- Analistas que necesitan inspeccionar rápidamente un dataset y pegar resultados en un chat.
- Agentes de IA que invocan la CLI siguiendo `SKILL.md`.

## 4. Alcance exacto de la v1.0

### 4.1 Interfaz general

- **Pantalla dividida**: visor del archivo original a la **izquierda** y Markdown limpio a la
  **derecha** (con alternancia entre vista renderizada y texto fuente).
- **Indicador visible "100 % Local / Offline"** permanente en la cabecera.
- **Zona de arrastrar y soltar** + selector de archivos clásico.
- Indicador de progreso durante el procesamiento (por lotes de páginas).
- Funciona sin conexión una vez cargada la aplicación.

### 4.2 Modo Documento (PDF y DOCX)

- **PDF** (vía `pdfjs-dist` en Web Worker, lotes de 10–20 páginas):
  - Vista previa del PDF original a la izquierda.
  - Reconstrucción por coordenadas a Markdown: títulos (por tamaño/peso de fuente),
    párrafos, listas, **tablas GFM**, lectura correcta de **doble columna** y
    **eliminación de encabezados/pies de página repetidos** y números de página.
- **DOCX** (vía `mammoth`): mismo flujo y misma salida Markdown (títulos, listas, tablas,
  negritas/cursivas, enlaces). Vista previa izquierda del HTML sanitizado.
- **Contador real de tokens** del Markdown resultante y **% de ahorro** frente al texto
  bruto extraído sin limpiar.
- Botones **"Copiar"** (portapapeles) y **"Descargar .md"**.

### 4.3 Modo Datos (CSV, JSON, Parquet) con DuckDB-WASM

- Carga local del archivo en DuckDB-WASM (en worker).
- **Tabla rápida**: vista paginada/virtualizada de las filas.
- **Estadísticas por columna**: tipo, nº de nulos, valores distintos, mín/máx, media
  (numéricas), etc.
- **Consola SQL** sobre el archivo cargado (la tabla se expone con un nombre predecible).
- Botón **"Copiar resultado como tabla Markdown"** (con límite configurable de filas
  para no inflar el contexto).

### 4.4 Empaquetado para agentes

- **CLI ligera** (Node.js) que reutiliza el mismo motor de extracción del navegador:
  `PDF/DOCX → Markdown` por stdout o a archivo, con estadísticas de tokens opcionales.
  Totalmente offline.
- **`SKILL.md`** estándar (front-matter `name` / `description` + instrucciones) listo para
  instalar en agentes de IA, describiendo cuándo y cómo invocar la CLI.

### 4.5 Calidad

- Suite de pruebas **Playwright** contra los archivos de `corpus/`.
- **Sanitización anti-XSS** de toda vista previa derivada de archivos del usuario.
- Uso de memoria contenido en equipos de **8 GB de RAM**.

## 5. Fuera de alcance de la v1.0

Queda **explícitamente excluido** de la v1.0:

- ❌ **Login**, cuentas de usuario, perfiles o sincronización entre dispositivos.
- ❌ **Base de datos remota** o cualquier almacenamiento en servidor/nube.
- ❌ **Chat de IA**, integración con proveedores de LLM o gestión de **API keys**.
- ❌ **Edición de PDF** (anotar, rellenar formularios, firmar, unir/dividir, reordenar).
- ❌ Telemetría, analítica o reporte remoto de errores (prohibido de forma permanente,
  ver `AGENTS.md`).
- ❌ OCR de PDFs escaneados / imágenes (los PDFs sin capa de texto se detectan y se avisa).
- ❌ Otros formatos (XLSX, PPTX, EPUB, HTML, imágenes) — candidatos para versiones futuras.
- ❌ Escritura/exportación de datos modificados desde el Modo Datos (solo lectura y consulta).
- ❌ Modo Datos en la CLI (la CLI v1.0 cubre la extracción de documentos).
- ❌ Aplicaciones de escritorio/móvil nativas o extensiones de navegador.

## 6. Requisitos no funcionales

| Requisito | Objetivo v1.0 |
| --------- | ------------- |
| Privacidad | 0 peticiones de red con datos del usuario; 0 dominios de terceros. |
| Rendimiento | PDF de 300 páginas procesado sin bloquear la UI en un equipo de 8 GB. |
| Memoria | Procesamiento por lotes de 10–20 páginas con liberación de recursos entre lotes. |
| Compatibilidad | Últimas 2 versiones estables de Chrome/Edge, Firefox y Safari. |
| Seguridad | Todo HTML de vista previa sanitizado; CSP restrictiva. |
| Código | TypeScript `strict: true`; `tsc --noEmit` y `npm run build` sin errores. |
| Accesibilidad | Navegable por teclado; contraste AA en los elementos principales. |

## 7. Métricas de éxito

- **Fidelidad de tablas**: ≥ 90 % de las tablas del corpus reconstruidas con el número
  correcto de filas y columnas.
- **Ahorro de tokens**: reducción media medible frente al texto bruto, reportada por
  `benchmark/` sobre el corpus.
- **Privacidad**: test automatizado que verifica que no se realiza ninguna petición a
  orígenes distintos del propio durante el procesamiento.
- **Estabilidad**: ningún cuelgue de pestaña con los documentos más grandes del corpus.
