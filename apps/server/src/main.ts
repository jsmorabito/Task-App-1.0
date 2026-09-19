import { serve } from '@hono/node-server';
import { trpcServer } from '@hono/trpc-server';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { runMigrations } from './db/migrate';
import { env } from './env';
import { connectorRoutes } from './routes/connectors';
import { ensureDefaultTeam } from './services/teams';
import { appRouter } from './trpc';

await runMigrations();
await ensureDefaultTeam();

const app = new Hono();

app.use('*', cors({ origin: env.WEB_ORIGIN }));
app.get('/health', (c) => c.json({ ok: true }));
app.use('/trpc/*', trpcServer({ router: appRouter, endpoint: '/trpc' }));
app.route('/', connectorRoutes);

serve({ fetch: app.fetch, port: env.PORT }, ({ port }) => {
  console.log(`API listening on http://localhost:${port}`);
});
