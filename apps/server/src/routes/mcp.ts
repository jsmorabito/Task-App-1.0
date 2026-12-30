import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { Hono } from 'hono';
import { env } from '../env';
import { publicOrigin } from '../lib/public-origin';
import { createMcpServer } from '../mcp-tools';
import { ownerActor } from '../services/actor';
import { verifyAccessToken } from '../services/oauth';
import { safeEqual } from '../services/oauth-core';

export const mcpRoutes = new Hono();

// Remote MCP. Two ways in: `Authorization: Bearer <API_TOKEN>` (Claude Code, scripts), or an OAuth
// access token (claude.ai / Claude app custom connectors, see routes/oauth.ts).
// Only mounted when API_TOKEN is set — an unauthenticated endpoint that can write your tasks
// must never exist. (Locally, use the stdio server instead.)
if (env.API_TOKEN) {
  const apiToken = env.API_TOKEN;
  mcpRoutes.use('/mcp', async (c, next) => {
    const [scheme, token] = c.req.header('authorization')?.split(' ') ?? [];
    const ok =
      scheme?.toLowerCase() === 'bearer' &&
      !!token &&
      (safeEqual(token, apiToken) || (await verifyAccessToken(token)));
    if (ok) return next();
    // Points a client at the OAuth metadata, which is how it learns to start the sign-in flow.
    c.header(
      'WWW-Authenticate',
      `Bearer resource_metadata="${publicOrigin(c)}/.well-known/oauth-protected-resource/mcp"`,
    );
    return c.json({ error: 'invalid_token', error_description: 'Sign-in required' }, 401);
  });
  mcpRoutes.all('/mcp', async (c) => {
    // Stateless: a fresh server + transport per request, so there are no sessions to store,
    // expire, or lose when the instance restarts.
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    // Every token still acts for the owner (OAuth tokens become their approver's in PR 3).
    await createMcpServer(() => ownerActor('mcp')).connect(transport);
    return transport.handleRequest(c.req.raw);
  });
}
