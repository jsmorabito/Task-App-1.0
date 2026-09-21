import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { Hono } from 'hono';
import { bearerAuth } from 'hono/bearer-auth';
import { env } from '../env';
import { createMcpServer } from '../mcp-tools';

export const mcpRoutes = new Hono();

// Remote MCP: Claude Code connects here with `Authorization: Bearer <API_TOKEN>`.
// Only mounted when API_TOKEN is set — an unauthenticated endpoint that can write your tasks
// must never exist. (Locally, use the stdio server instead.)
if (env.API_TOKEN) {
  mcpRoutes.use('/mcp', bearerAuth({ token: env.API_TOKEN }));
  mcpRoutes.all('/mcp', async (c) => {
    // Stateless: a fresh server + transport per request, so there are no sessions to store,
    // expire, or lose when the instance restarts.
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    await createMcpServer().connect(transport);
    return transport.handleRequest(c.req.raw);
  });
}
