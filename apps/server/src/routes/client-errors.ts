import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import { sessionAccount } from '../auth';

const crash = z.object({
  message: z.string().max(500),
  stack: z.string().max(4000).optional(),
  component: z.string().max(2000).optional(),
  page: z.string().max(300),
});

/**
 * A page that crashed in someone's browser (web `ErrorBoundary`), written to the server's log: otherwise
 * whoever runs it only hears of it if they are told. Signed-in people only, so strangers can't fill it.
 */
export const clientErrorRoutes = new Hono();

clientErrorRoutes.post('/client-errors', bodyLimit({ maxSize: 32 * 1024 }), async (c) => {
  const account = await sessionAccount(c);
  if (!account) return c.json({ error: 'Sign in required' }, 401);
  const report = crash.safeParse(await c.req.json().catch(() => null));
  if (!report.success) return c.json({ error: 'Not a crash report' }, 400);
  // One line of JSON, so what a browser sends can't pass for other log lines.
  console.error('Browser crash:', JSON.stringify({ account: account.id, ...report.data }));
  return c.body(null, 204);
});
