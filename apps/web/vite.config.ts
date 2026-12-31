import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    port: 3100,
    strictPort: true,
    // The API runs on :4100 (override with API_URL). Proxying keeps the browser same-origin (no CORS) and means
    // reaching the app over Tailscale only needs this one port. The Host header is kept (not
    // rewritten to the API's) so URLs the API builds from it — the OAuth metadata's endpoints, the
    // consent redirect — point back here.
    proxy: Object.fromEntries(
      ['/trpc', '/auth', '/calendar.ics', '/mcp', '/oauth', '/.well-known', '/agent', '/files'].map(
        (path) => [
          path,
          { target: process.env.API_URL ?? 'http://localhost:4100', changeOrigin: false },
        ],
      ),
    ),
  },
});
