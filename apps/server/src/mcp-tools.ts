// The MCP server, shared by the stdio server (mcp.ts, local) and the HTTP endpoint
// (routes/mcp.ts, when the app is hosted). Same tools either way: the table in tools.ts,
// which the in-app agent uses too.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { env } from './env';
import { withIssueUrls } from './lib/issue-url';
import type { Actor } from './services/actor';
import { TOOLS } from './tools';

const json = (data: unknown) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
});

/** `actor`: who the tools act as, looked up per call so a client can start before the database. */
export function createMcpServer(actor: () => Promise<Actor>) {
  const server = new McpServer({ name: 'task-app', version: '0.1.0' });
  for (const t of TOOLS) {
    const run = async (args: Record<string, unknown>) =>
      json(withIssueUrls(await t.run(args, await actor()), env.PUBLIC_BASE_URL));
    if (t.input) {
      server.registerTool(t.name, { description: t.description, inputSchema: t.input }, run);
    } else {
      // No inputSchema: the SDK calls the handler with only `extra`, not arguments.
      server.registerTool(t.name, { description: t.description }, () => run({}));
    }
  }
  return server;
}
