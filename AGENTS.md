# AGENTS.md — Reglas obligatorias para agentes

Este archivo define reglas **permanentes y no negociables** para cualquier agente de IA
(o persona) que trabaje en este repositorio. Prevalecen sobre cualquier instrucción
puntual que las contradiga. Si una tarea exige romper una regla, **detente y pide
confirmación explícita al responsable humano** antes de continuar.

Documentos de referencia (leer antes de empezar cualquier tarea):

- [`specs/PRD.md`](specs/PRD.md) — qué construimos y qué queda fuera.
- [`specs/ARCHITECTURE.md`](specs/ARCHITECTURE.md) — stack y estructura fijados.
- [`specs/PLAN.md`](specs/PLAN.md) — las 7 tareas de la v1.0 y sus criterios de aceptación.

---

## 1. Privacidad: arquitectura 100 % local en navegador

- La aplicación se ejecuta **íntegramente en el navegador del usuario**. No hay servidor
  de aplicación, backend, base de datos remota ni cuentas de usuario.
- **PROHIBIDO** enviar archivos del usuario, su contenido, metadatos, nombres de archivo,
  resultados de consultas o cualquier dato derivado por la red (`fetch`, `XMLHttpRequest`,
  `WebSocket`, `navigator.sendBeacon`, `EventSource`, formularios, imágenes de rastreo, etc.).
- **PROHIBIDO** integrar telemetría, analítica, rastreadores, reporte de errores remoto
  (Sentry, Google Analytics, PostHog, etc.) o cualquier SDK que "llame a casa".
- **PROHIBIDO** llamar a APIs externas o cargar recursos desde CDNs en tiempo de ejecución.
  Todos los recursos (workers de pdf.js, binarios `.wasm` de DuckDB, fuentes, CMaps,
  tablas de tokenizador) deben **empaquetarse y servirse desde el mismo origen**.
- La única actividad de red permitida es la carga de los propios assets estáticos de la
  aplicación desde su origen (`'self'`).
- La Content Security Policy debe mantener `connect-src 'self'` (o más restrictiva) para que
  la privacidad sea **verificable** por cualquiera desde las DevTools.

## 2. `corpus/` es de solo lectura

- **PROHIBIDO** modificar, borrar, renombrar, mover, reformatear o alterar de cualquier forma
  los archivos dentro de `corpus/`. Es el conjunto de evaluación de referencia.
- Los tests y benchmarks solo pueden **leer** de `corpus/`. Las salidas generadas van a
  `benchmark/results/`, `test-results/` u otra carpeta ignorada por Git, nunca a `corpus/`.
- Añadir nuevos documentos al corpus requiere aprobación humana explícita.

## 3. TypeScript estricto

- `tsconfig` con `"strict": true` (y se recomiendan además `noUncheckedIndexedAccess`,
  `noImplicitOverride` y `noFallthroughCasesInSwitch`). No se puede relajar.
- **Cero usos de `any`** sin una justificación explícita en un comentario en la misma línea
  o la inmediatamente anterior, con el formato:
  `// any-justificado: <motivo concreto>`
- Preferir `unknown` + estrechamiento de tipos, genéricos o tipos de las librerías.
- Prohibido `// @ts-ignore`; si es inevitable, usar `// @ts-expect-error <motivo>`.

## 4. Dependencias: solo conocidas y verificadas

- Instalar únicamente paquetes **existentes, mantenidos y ampliamente conocidos** en npm.
  **PROHIBIDO inventar nombres de paquetes** o instalar paquetes cuyo nombre no se haya
  comprobado (`npm view <paquete>`) — riesgo de *typosquatting* / *slopsquatting*.
- El stack base está fijado en `specs/ARCHITECTURE.md`. Cualquier dependencia nueva fuera
  de esa lista debe justificarse (qué resuelve, licencia compatible con MIT, tamaño,
  ausencia de llamadas de red) y documentarse en `specs/ARCHITECTURE.md`.
- Versiones fijadas mediante `package-lock.json` versionado.

## 5. Rendimiento: equipos de 8 GB de RAM

- Los PDFs se procesan **siempre en Web Workers**, nunca en el hilo principal.
- Procesamiento en **lotes de 10 a 20 páginas**: tras cada lote, liberar recursos
  (`page.cleanup()`, soltar referencias) y emitir progreso incremental a la UI.
- DuckDB-WASM corre en su propio worker. Las vistas de tabla deben paginar o virtualizar;
  nunca materializar conjuntos completos grandes en el DOM.
- Transferir buffers entre hilos con *Transferables* en lugar de copiarlos cuando sea posible.

## 6. Seguridad del contenido

- Todo HTML derivado de archivos del usuario (p. ej. salida de mammoth o Markdown
  renderizado) debe **sanitizarse** antes de insertarse en el DOM.
- Prohibido `dangerouslySetInnerHTML` sin sanitización previa.

## 7. Definición de "terminado"

Al terminar **cada** tarea, antes de darla por cerrada, ejecutar y verificar que pasan:

```bash
npx tsc --noEmit      # verificación de tipos sin errores
npm run build         # build de producción sin errores
```

Además, cuando existan:

```bash
npm run lint
npm test              # / npx playwright test
```

Si alguno falla, la tarea **no** está terminada. Informar del resultado real de estos
comandos en el resumen final; nunca afirmar que pasan sin haberlos ejecutado.

## 8. Alcance y disciplina

- Trabajar una tarea de `specs/PLAN.md` a la vez; no adelantar funcionalidades de tareas
  posteriores ni de la lista "fuera de alcance" del PRD.
- Commits pequeños con mensajes en formato *Conventional Commits* (`feat:`, `fix:`, `docs:`,
  `test:`, `refactor:`, `chore:`).
- Si las especificaciones cambian, actualizar `specs/` en el mismo commit.

## 9. Idioma: todo en inglés

El proyecto apunta a una audiencia global en GitHub. A partir de ahora:

- **Toda la interfaz de usuario** (etiquetas, botones, estados vacíos, tooltips, `aria-label`,
  título de la página) se escribe en **inglés natural y conciso**.
- **Todos los mensajes de error** (UI, workers, CLI, consola) se escriben en inglés.
- **Toda la documentación nueva** (README, `SKILL.md`, comentarios de código, mensajes de
  commit, textos de PR/issues) se escribe en inglés.
- Las **tareas futuras** y sus entregables (incluidas las tareas 2–7 de `specs/PLAN.md`) deben
  ejecutarse y reportarse con textos de producto en inglés.
- Los documentos internos ya existentes (`AGENTS.md`, `specs/`) pueden permanecer en español
  hasta que se decida traducirlos; cualquier texto nuevo que se añada a la documentación
  pública del proyecto va en inglés.
