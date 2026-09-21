import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 3100,
    strictPort: true,
    // The API runs on :4100 (override with API_URL). Proxying keeps the browser same-origin (no CORS) and means
    // reaching the app over Tailscale only needs this one port.
    proxy: Object.fromEntries(
      ['/trpc', '/auth'].map((path) => [path, process.env.API_URL ?? 'http://localhost:4100']),
    ),
  },
});
