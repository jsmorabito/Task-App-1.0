import { getConnector, listConnectors } from '@task-app/connectors';
import { Hono, type MiddlewareHandler } from 'hono';
import { bearerAuth } from 'hono/bearer-auth';
import { z, ZodError } from 'zod';
import { NO_WORKSPACE } from '../auth';
import { env } from '../env';
import { createConnectorContext } from '../services/connector-context';
import { connectorStatus, pullConnector } from '../services/connector-runtime';
import { BadRequestError, NotFoundError } from '../services/errors';
import { FIRST_WORKSPACE, type Scope } from '../services/scope';
import { serverOwnerWorkspace } from '../services/users';

type Env = { Variables: { scope: Scope } };
export const connectorRoutes = new Hono<Env>();

// Open on localhost by default; required in production (see env.ts).
// Scoped to these paths on purpose: a blanket '*' would also gate anything mounted after this
// router — including the web app itself.
if (env.API_TOKEN) {
  const requireToken = bearerAuth({ token: env.API_TOKEN });
  connectorRoutes.use('/connectors', requireToken);
  connectorRoutes.use('/connectors/*', requireToken);
  connectorRoutes.use('/webhooks/*', requireToken);
}

/**
 * `?workspace=<slug>` (many senders can't set a header); without it, the first one. One that doesn't
 * exist is refused, never replaced by the first: that would file the sender's work with other people.
 */
const inNamedWorkspace: MiddlewareHandler<Env> = async (c, next) => {
  const slug = c.req.query('workspace');
  const scope = slug === undefined ? FIRST_WORKSPACE : await serverOwnerWorkspace({ slug });
  if (!scope) return c.json({ error: NO_WORKSPACE }, 404);
  c.set('scope', scope);
  return next();
};

connectorRoutes.get('/connectors', inNamedWorkspace, (c) =>
  c.json(
    listConnectors().map((connector) => ({
      id: connector.id,
      name: connector.name,
      description: connector.description,
      pull: !!connector.pull,
      webhook: !!connector.webhook,
      status: connectorStatus(connector, c.get('scope')),
    })),
  ),
);

connectorRoutes.post('/webhooks/:id', inNamedWorkspace, async (c) => {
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
      createConnectorContext(connector.id, c.get('scope')),
    );
    return c.json(result?.body ?? { ok: true }, (result?.status ?? 200) as 200);
  } catch (err) {
    if (err instanceof ZodError) return c.json({ error: z.prettifyError(err) }, 400);
    if (err instanceof BadRequestError) return c.json({ error: err.message }, 400);
    throw err;
  }
});

connectorRoutes.post('/connectors/:id/pull', inNamedWorkspace, async (c) => {
  const connector = getConnector(c.req.param('id'));
  if (!connector?.pull) return c.json({ error: 'This connector does not support pull' }, 404);
  try {
    await pullConnector(connector, c.get('scope'));
    return c.json({ ok: true });
  } catch (err) {
    if (err instanceof NotFoundError) return c.json({ error: err.message }, 404);
    throw err;
  }
});
