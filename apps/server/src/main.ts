import { existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { trpcServer } from '@hono/trpc-server';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import { requestAuth } from './auth';
import { runMigrations } from './db/migrate';
import { env, isProduction } from './env';
import { agentRoutes } from './routes/agent';
import { authRoutes } from './routes/auth';
import { calendarRoutes } from './routes/calendar';
import { clientErrorRoutes } from './routes/client-errors';
import { connectorRoutes } from './routes/connectors';
import { fileRoutes } from './routes/files';
import { mcpRoutes } from './routes/mcp';
import { oauthRoutes } from './routes/oauth';
import { startConnectors, stopConnectors } from './services/connector-runtime';
import { startRecurringRuntime, stopRecurringRuntime } from './services/recurring-runtime';
import { startTrashRuntime, stopTrashRuntime } from './services/trash-runtime';
import { FIRST_WORKSPACE } from './services/scope';
import { ensureDefaultTeam } from './services/teams';
import { applyOwnerPassword } from './services/users';
import { appRouter } from './trpc';

await runMigrations();
await applyOwnerPassword(env.OWNER_PASSWORD_HASH);
await ensureDefaultTeam(FIRST_WORKSPACE);

const app = new Hono();

if (isProduction) app.use('*', secureHeaders());
app.use('*', cors({ origin: env.WEB_ORIGIN }));

// ── API ─────────────────────────────────────────────────────────────────────────
app.get('/health', (c) => c.json({ ok: true }));
app.route('/', authRoutes);
app.use(
  '/trpc/*',
  trpcServer({
    router: appRouter,
    endpoint: '/trpc',
    createContext: (_opts, c) => requestAuth(c),
  }),
);
app.route('/', connectorRoutes); // /webhooks/:id, /connectors — bearer API_TOKEN
app.route('/', mcpRoutes); // /mcp — bearer API_TOKEN or an OAuth access token
app.route('/', oauthRoutes); // /oauth/*, /.well-known/oauth-* — the connector sign-in
app.route('/', calendarRoutes); // /calendar.ics — ?token=CALENDAR_TOKEN
app.route('/', agentRoutes); // /agent/chat — the in-app agent, browser session only
app.route('/', clientErrorRoutes); // /client-errors — a page that crashed in someone's browser
app.route('/', fileRoutes); // /files — images in issues, for people in their workspace

// ── Web app ─────────────────────────────────────────────────────────────────────
// In production the API also serves the built SPA, so the whole app is one process on one port.
// (In development Vite serves it and proxies /trpc here.) The files are public by design —
// they contain no data; the app shows a login screen until /auth/session says you're in.
const webDist = fileURLToPath(new URL('../../web/dist', import.meta.url));
if (existsSync(join(webDist, 'index.html'))) {
  const root = relative(process.cwd(), webDist) || '.';
  const cacheControl = (path: string, c: { header: (k: string, v: string) => void }) =>
    c.header(
      'Cache-Control',
      // Vite fingerprints everything in /assets, so it can be cached forever; index.html never.
      path.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    );
  app.use('/*', serveStatic({ root, onFound: cacheControl }));
  // Client-side routes (/settings, /issue/TSK-1, …) all resolve to the SPA shell.
  app.get('*', serveStatic({ root, path: 'index.html', onFound: cacheControl }));
}

const server = serve({ fetch: app.fetch, port: env.PORT }, ({ port }) => {
  console.log(`API listening on http://localhost:${port}`);
});

await startConnectors();
startRecurringRuntime();
startTrashRuntime();

// Let connectors flush their state (tsx watch restarts and hosts' deploys send SIGTERM).
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close();
    stopRecurringRuntime();
    stopTrashRuntime();
    void stopConnectors().finally(() => process.exit(0));
  });
}
