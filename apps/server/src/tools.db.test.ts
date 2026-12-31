import assert from 'node:assert/strict';
import { test } from 'node:test';
import { owner, USER } from './test-actors';

// Opt-in, like the other *.db.test.ts files: TEST_DATABASE_URL must name a test/scratch database.
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && /test|scratch/i.test(new URL(url).pathname);

test(
  'tools: MCP and the agent share one table, attributed by source; agent writes stay out of the inbox',
  { skip: !safe && 'set TEST_DATABASE_URL to a test/scratch database' },
  async () => {
    process.env.DATABASE_URL = url; // read when `db` is first imported, below
    const { runMigrations } = await import('./db/migrate');
    const { db, schema } = await import('./db');
    const { and, eq } = await import('drizzle-orm');
    const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
    const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');
    const { createMcpServer } = await import('./mcp-tools');
    const { TOOLS } = await import('./tools');
    const { listInbox } = await import('./services/inbox');
    const { createLabel } = await import('./services/labels');
    const { ensureDefaultTeam, listTeams } = await import('./services/teams');

    await runMigrations();
    await ensureDefaultTeam(USER);
    // A regular team: the intake team (workspace triage) refuses new issues while it is off.
    const [team] = (await listTeams(USER)).filter((x) => x.kind === 'team');
    if (!team) throw new Error('no team');
    const suffix = Date.now().toString(36);
    const tool = (name: string) => TOOLS.find((t) => t.name === name)!;

    // Over MCP: the write is attributed to 'mcp' and is inbox news.
    const [a, b] = InMemoryTransport.createLinkedPair();
    await createMcpServer(() => owner('mcp')).connect(a);
    const client = new Client({ name: 'test', version: '1' });
    await client.connect(b);
    const res = await client.callTool({
      name: 'create_issue',
      arguments: { title: `mcp ${suffix}`, teamKey: team.key },
    });
    const viaMcp = JSON.parse((res.content as { text: string }[])[0]!.text);
    const created = (id: string) =>
      db
        .select()
        .from(schema.issueHistory)
        .where(and(eq(schema.issueHistory.issueId, id), eq(schema.issueHistory.field, 'created')));
    assert.equal((await created(viaMcp.id))[0]?.source, 'mcp');

    // From the agent chat: same tool, its own source, and not in the inbox.
    const viaAgent = (await tool('create_issue').run(
      { title: `agent ${suffix}`, teamKey: team.key },
      await owner('agent-chat'),
    )) as { id: string; identifier: string };
    assert.equal((await created(viaAgent.id))[0]?.source, 'agent-chat');
    await tool('update_issue').run(
      { ref: viaAgent.identifier, priority: 2 },
      await owner('agent-chat'),
    );
    const inboxIds = (await listInbox(await owner())).map((row) => row.issue.id);
    assert.ok(inboxIds.includes(viaMcp.id), 'MCP writes are inbox news');
    assert.ok(!inboxIds.includes(viaAgent.id), 'agent-chat writes are not');

    // Pictures are for the web: a model gets the names without the base64.
    const image = `data:image/png;base64,${'A'.repeat(12_000)}`;
    const [agent] = await db
      .insert(schema.assignees)
      .values({ workspaceId: USER.workspaceId, kind: 'agent', name: `Pictured ${suffix}`, image })
      .returning();
    const listed = (await tool('list_assignees').run({}, await owner('agent-chat'))) as {
      id: string;
    }[];
    assert.ok(listed.some((row) => row.id === agent!.id));
    assert.ok(!JSON.stringify(listed).includes('data:image/'));
    await db.delete(schema.assignees).where(eq(schema.assignees.id, agent!.id));

    // Label groups are refused for the agent, like for the owner and MCP (not silently dropped).
    await createLabel({ teamId: team.id, name: `Group ${suffix}`, isGroup: true }, USER);
    await assert.rejects(async () =>
      tool('update_issue').run(
        { ref: viaAgent.identifier, labels: [`Group ${suffix}`] },
        await owner('agent-chat'),
      ),
    );

    // Read tools are marked read-only; nothing in the table deletes issues, projects or initiatives.
    // The one delete is for a Checklist item, a plain checkbox. Think twice before adding another.
    assert.equal(tool('list_issues').write, false);
    assert.equal(tool('update_issue').write, true);
    assert.deepEqual(
      TOOLS.map((t) => t.name).filter((n) => /^(delete|trash|purge)_/.test(n)),
      ['delete_checklist_item'],
    );

    await client.close();
  },
);
