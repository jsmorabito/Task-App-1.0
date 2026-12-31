// The MCP server, shared by the stdio server (mcp.ts, local) and the HTTP endpoint
// (routes/mcp.ts, when the app is hosted). Same tools either way: the table in tools.ts,
// which the in-app agent uses too.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { env } from './env';
import { withIssueUrls } from './lib/issue-url';
import type { PersonActor } from './services/actor';
import { viewImages } from './services/images';
import { TOOLS, type ToolDef } from './tools';

const text = (value: string) => ({ type: 'text' as const, text: value });
const json = (data: unknown) => text(JSON.stringify(data, null, 2));

/** Claude's apps refuse a whole result, its text too, over about 1 MB. */
const MAX_RESULT = 1_000_000;

/** The images a result refers to, each after a line saying which one it is, in the room `used` leaves. */
async function imagesOf(tool: ToolDef, result: unknown, used: number, actor: PersonActor) {
  if (!tool.images) return [];
  const ids = tool.images(result);
  // Base64 is a third longer than the bytes; 100 for each address line.
  const room = ((MAX_RESULT - used - ids.length * 100) * 3) / 4;
  const { shown, left, never } = await viewImages(ids, room, actor);
  const list = (some: string[]) => some.map((id) => `/files/${id}`).join(', ');
  return [
    ...shown.flatMap(({ id, mime, bytes }) => [
      text(`/files/${id}`),
      { type: 'image' as const, data: bytes.toString('base64'), mimeType: mime },
    ]),
    ...(left.length ? [text(`Not shown here, see them with get_image: ${list(left)}`)] : []),
    ...(never.length
      ? [text(`Too large or damaged, so only the app can open them: ${list(never)}`)]
      : []),
  ];
}

/**
 * `actor`: who the tools act as, looked up per call so a client can start before the database.
 * `slug`: their workspace's address, so issue links open there; without it they open the first one.
 */
export function createMcpServer(actor: () => Promise<PersonActor>, slug?: string) {
  const webBase = () =>
    env.PUBLIC_BASE_URL && slug
      ? `${env.PUBLIC_BASE_URL.replace(/\/+$/, '')}/w/${slug}`
      : env.PUBLIC_BASE_URL;
  const server = new McpServer({ name: 'task-app', title: 'Tasker', version: '0.1.0' });
  for (const t of TOOLS) {
    const run = async (args: Record<string, unknown>) => {
      const who = await actor();
      const result = await t.run(args, who);
      // The JSON first: clients that read only one part read that.
      const main = json(withIssueUrls(result, webBase()));
      const images = await imagesOf(t, result, Buffer.byteLength(main.text), who);
      return { content: [main, ...images] };
    };
    if (t.input) {
      server.registerTool(t.name, { description: t.description, inputSchema: t.input }, run);
    } else {
      // No inputSchema: the SDK calls the handler with only `extra`, not arguments.
      server.registerTool(t.name, { description: t.description }, () => run({}));
    }
  }
  return server;
}
