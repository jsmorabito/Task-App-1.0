import { Hono } from 'hono';
import { NO_WORKSPACE, requestPerson, sessionAccount } from '../auth';
import { agentChatInput, runAgentTurn } from '../services/agent';
import { BadRequestError, NotFoundError } from '../services/errors';

export const agentRoutes = new Hono();

// The in-app agent chat (services/agent.ts). Streams, so it is a plain route rather than tRPC.
// Browser session only, like /trpc: the API token is for machines and does not open it.
agentRoutes.post('/agent/chat', async (c) => {
  const account = await sessionAccount(c);
  if (!account) return c.json({ error: 'Sign-in required' }, 401);
  const user = await requestPerson(c, account);
  if (!user) return c.json({ error: NO_WORKSPACE }, 404);
  // Chats don't belong to a person yet, so they are all the server owner's.
  if (!user.isServerOwner) {
    return c.json({ error: 'Only the server owner can use the agent' }, 403);
  }
  const parsed = agentChatInput.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: parsed.error.message }, 400);
  try {
    // The request's signal aborts when the browser stops or disconnects: no further tool calls run.
    return await runAgentTurn(parsed.data, user, c.req.raw.signal);
  } catch (error) {
    if (error instanceof BadRequestError) return c.json({ error: error.message }, 400);
    if (error instanceof NotFoundError) return c.json({ error: error.message }, 404);
    throw error;
  }
});
