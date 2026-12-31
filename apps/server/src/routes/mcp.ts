import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { Hono } from 'hono';
import { NO_WORKSPACE } from '../auth';
import { env } from '../env';
import { publicOrigin } from '../lib/public-origin';
import { createMcpServer } from '../mcp-tools';
import { verifyAccessToken } from '../services/oauth';
import { safeEqual } from '../services/oauth-core';
import { FIRST_WORKSPACE } from '../services/scope';
import { serverOwnerWorkspace, workspaceFor, type TheirWorkspace } from '../services/users';
import { isSlug } from '../services/workspaces';

export const mcpRoutes = new Hono<{ Variables: { workspace: TheirWorkspace } }>();

// Remote MCP. Two ways in: `Authorization: Bearer <API_TOKEN>` (Claude Code, scripts), or an OAuth
// access token (claude.ai / Claude app custom connectors, see routes/oauth.ts). The API token acts for
// the server owner, an OAuth token for whoever approved it.
//
// `/mcp/<slug>` is one workspace's address, so two workspaces can be two connectors. At plain `/mcp` an
// OAuth token reaches the workspace it was approved for, and API_TOKEN the first one.
// Only mounted when API_TOKEN is set — an unauthenticated endpoint that can write your tasks
// must never exist. (Locally, use the stdio server instead.)
if (env.API_TOKEN) {
  const apiToken = env.API_TOKEN;
  const PATH = '/mcp/:slug?';
  mcpRoutes.use(PATH, async (c, next) => {
    const slug = c.req.param('slug');
    if (slug !== undefined && !isSlug(slug)) return c.json({ error: NO_WORKSPACE }, 404);

    const [scheme, token] = c.req.header('authorization')?.split(' ') ?? [];
    const bearer = scheme?.toLowerCase() === 'bearer' ? token : undefined;
    if (bearer && safeEqual(bearer, apiToken)) {
      const workspace = await serverOwnerWorkspace(slug === undefined ? FIRST_WORKSPACE : { slug });
      if (!workspace) return c.json({ error: NO_WORKSPACE }, 404);
      c.set('workspace', workspace);
      return next();
    }

    const approver = bearer ? await verifyAccessToken(bearer) : null;
    if (!approver) {
      // Points a client at the OAuth metadata, which is how it learns to start the sign-in flow.
      const metadata = `${publicOrigin(c)}/.well-known/oauth-protected-resource/mcp${slug ? `/${slug}` : ''}`;
      c.header('WWW-Authenticate', `Bearer resource_metadata="${metadata}"`);
      return c.json({ error: 'invalid_token', error_description: 'Sign-in required' }, 401);
    }
    // Checked on every call: a connection ends with its person's access.
    const workspace = await workspaceFor(approver.userId, approver);
    if (!workspace || (slug !== undefined && slug !== workspace.slug)) {
      const reason = workspace
        ? 'This connection is for another workspace'
        : 'Whoever approved this connection no longer has access to its workspace';
      return c.json({ error: 'access_denied', error_description: reason }, 403);
    }
    c.set('workspace', workspace);
    return next();
  });
  mcpRoutes.all(PATH, async (c) => {
    // Stateless: a fresh server + transport per request, so there are no sessions to store,
    // expire, or lose when the instance restarts.
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    const { workspaceId, userId, slug } = c.get('workspace');
    const actor = { workspaceId, userId, source: 'mcp' };
    await createMcpServer(async () => actor, slug).connect(transport);
    return transport.handleRequest(c.req.raw);
  });
}
