import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * La CSP de index.html es la de producción (estricta). El servidor de desarrollo
 * necesita, además, el preámbulo inline de React Fast Refresh, estilos inyectados
 * y el WebSocket de HMR hacia el propio origen. Solo en `vite dev` se relaja.
 */
function devCsp(): Plugin {
  return {
    name: 'localdoc-dev-csp',
    apply: 'serve',
    transformIndexHtml(html) {
      return html
        .replace("script-src 'self'", "script-src 'self' 'unsafe-inline'")
        .replace("style-src 'self'", "style-src 'self' 'unsafe-inline'")
        .replace("connect-src 'self'", "connect-src 'self' ws://localhost:* ws://127.0.0.1:*");
    },
  };
}

const base = process.env['GITHUB_PAGES'] === 'true' ? '/localdoc/' : '/';

export default defineConfig({
  base,
  plugins: [react(), tailwindcss(), devCsp()],
  worker: { format: 'es' },
});
