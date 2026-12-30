import assert from 'node:assert/strict';
import { test } from 'node:test';
import { via } from './test-actors';

// Opt-in, like the other *.db.test.ts files: TEST_DATABASE_URL must name a test/scratch database.
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && /test|scratch/i.test(new URL(url).pathname);

test(
  'mcp: issues carry a url built from PUBLIC_BASE_URL, and none when it is unset',
  { skip: !safe && 'set TEST_DATABASE_URL to a test/scratch database' },
  async () => {
    process.env.DATABASE_URL = url; // read when `db` is first imported, below
    process.env.PUBLIC_BASE_URL = 'https://tasks.example.com';
    const { runMigrations } = await import('./db/migrate');
    const { db, schema } = await import('./db');
    const { eq } = await import('drizzle-orm');
    const { env } = await import('./env');
    const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
    const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');
    const { createMcpServer } = await import('./mcp-tools');
    const { ensureDefaultTeam } = await import('./services/teams');

    await runMigrations();
    await ensureDefaultTeam();
    const [team] = await db
      .select()
      .from(schema.teams)
      .where(eq(schema.teams.kind, 'team'))
      .limit(1);
    if (!team) throw new Error('no team');

    const [a, b] = InMemoryTransport.createLinkedPair();
    await createMcpServer(async () => via('mcp')).connect(a);
    const client = new Client({ name: 'test', version: '1' });
    await client.connect(b);
    const call = async (name: string, args: Record<string, unknown>) => {
      const res = await client.callTool({ name, arguments: args });
      return JSON.parse((res.content as { text: string }[])[0]!.text);
    };

    const title = `url ${Date.now().toString(36)}`;
    const created = await call('create_issue', { title, teamKey: team.key, status: undefined });
    const expected = `https://tasks.example.com/issue/${created.identifier}`;
    assert.equal(created.url, expected);

    assert.equal((await call('get_issue', { ref: created.identifier })).url, expected);
    const listed = await call('list_issues', { query: title, includeTriage: true });
    assert.equal(
      listed.find((i: { identifier: string }) => i.identifier === created.identifier)?.url,
      expected,
    );
    assert.equal(
      (await call('update_issue', { ref: created.identifier, priority: 2 })).url,
      expected,
    );

    // No base URL: no url anywhere, rather than a guess.
    env.PUBLIC_BASE_URL = undefined;
    assert.ok(!('url' in (await call('get_issue', { ref: created.identifier }))));
    const again = await call('list_issues', { query: title, includeTriage: true });
    assert.ok(again.every((i: object) => !('url' in i)));
  },
);
