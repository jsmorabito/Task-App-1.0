// MCP server over stdio — lets Claude (Code / Desktop) and any other MCP client read and write
// tasks. It talks to the same Postgres as the web app, so the API server doesn't need to be running.
//
//   claude mcp add task-app -- pnpm --silent --dir <repo>/apps/server mcp
//
// Hosting the app? Use the HTTP endpoint instead (see README → Deploy): POST /mcp.
// stdout is the protocol channel: never console.log here, use console.error.
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { pool } from './db';
import { createMcpServer } from './mcp-tools';
import { ownerActor } from './services/actor';
import { FIRST_WORKSPACE } from './services/scope';

await createMcpServer(() => ownerActor('mcp', FIRST_WORKSPACE)).connect(new StdioServerTransport());

// Let the pool close so the process exits when the client disconnects.
process.stdin.on('close', () => void pool.end());
console.error('task-app MCP server ready');
