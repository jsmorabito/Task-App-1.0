// The MCP server, shared by the stdio server (mcp.ts, local) and the HTTP endpoint
// (routes/mcp.ts, when the app is hosted). Same tools either way: the table in tools.ts,
// which the in-app agent uses too.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { env } from './env';
import { withIssueUrls } from './lib/issue-url';
import type { PersonActor } from './services/actor';
import { TOOLS } from './tools';

const json = (data: unknown) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
});

/**
 * `actor`: who the tools act as, looked up per call so a client can start before the database.
 * `slug`: their workspace's address, so issue links open there; without it they open the first one.
 */
export function createMcpServer(actor: () => Promise<PersonActor>, slug?: string) {
  const webBase = () =>
    env.PUBLIC_BASE_URL && slug
      ? `${env.PUBLIC_BASE_URL.replace(/\/+$/, '')}/w/${slug}`
      : env.PUBLIC_BASE_URL;
  const server = new McpServer({ name: 'task-app', version: '0.1.0' });
  for (const t of TOOLS) {
    const run = async (args: Record<string, unknown>) =>
      json(withIssueUrls(await t.run(args, await actor()), webBase()));
    if (t.input) {
      server.registerTool(t.name, { description: t.description, inputSchema: t.input }, run);
    } else {
      // No inputSchema: the SDK calls the handler with only `extra`, not arguments.
      server.registerTool(t.name, { description: t.description }, () => run({}));
    }
  }
  return server;
}
