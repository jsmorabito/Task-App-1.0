import { getConnector, listConnectors } from '@task-app/connectors';
import { Hono } from 'hono';
import { bearerAuth } from 'hono/bearer-auth';
import { z, ZodError } from 'zod';
import { env } from '../env';
import { createConnectorContext, getConnectorStatus } from '../services/connector-context';
import { BadRequestError } from '../services/errors';
import { FIRST_WORKSPACE } from '../services/scope';

export const connectorRoutes = new Hono();

// Open on localhost by default; required in production (see env.ts).
// Scoped to these paths on purpose: a blanket '*' would also gate anything mounted after this
// router — including the web app itself.
if (env.API_TOKEN) {
  const requireToken = bearerAuth({ token: env.API_TOKEN });
  connectorRoutes.use('/connectors', requireToken);
  connectorRoutes.use('/connectors/*', requireToken);
  connectorRoutes.use('/webhooks/*', requireToken);
}

connectorRoutes.get('/connectors', (c) =>
  c.json(
    listConnectors().map(({ id, name, description, pull, webhook }) => ({
      id,
      name,
      description,
      pull: !!pull,
      webhook: !!webhook,
      status: getConnectorStatus(id, FIRST_WORKSPACE),
    })),
  ),
);

connectorRoutes.post('/webhooks/:id', async (c) => {
  const connector = getConnector(c.req.param('id'));
  if (!connector?.webhook) return c.json({ error: 'No webhook handler for this connector' }, 404);

  const rawBody = await c.req.text();
  let body: unknown = rawBody;
  try {
    body = JSON.parse(rawBody);
  } catch {
    // non-JSON body: connectors get the raw string
  }

  try {
    const result = await connector.webhook(
      { headers: c.req.raw.headers, body, rawBody },
      createConnectorContext(connector.id, FIRST_WORKSPACE),
    );
    return c.json(result?.body ?? { ok: true }, (result?.status ?? 200) as 200);
  } catch (err) {
    if (err instanceof ZodError) return c.json({ error: z.prettifyError(err) }, 400);
    if (err instanceof BadRequestError) return c.json({ error: err.message }, 400);
    throw err;
  }
});

connectorRoutes.post('/connectors/:id/pull', async (c) => {
  const connector = getConnector(c.req.param('id'));
  if (!connector?.pull) return c.json({ error: 'This connector does not support pull' }, 404);
  await connector.pull(createConnectorContext(connector.id, FIRST_WORKSPACE));
  return c.json({ ok: true });
});
