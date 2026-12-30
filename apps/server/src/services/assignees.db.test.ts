import assert from 'node:assert/strict';
import { test } from 'node:test';

// Opt-in, like the other *.db.test.ts files: TEST_DATABASE_URL must name a test/scratch database.
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && /test|scratch/i.test(new URL(url).pathname);

test(
  'assignees: names resolve, agents are created once, deleting one unassigns through the history',
  { skip: !safe && 'set TEST_DATABASE_URL to a test/scratch database' },
  async () => {
    process.env.DATABASE_URL = url; // read when `db` is first imported, below
    const { runMigrations } = await import('../db/migrate');
    const { db, schema } = await import('../db');
    const { eq, sql } = await import('drizzle-orm');
    const assignees = await import('./assignees');
    const issues = await import('./issues');
    const recurring = await import('./recurring-issues');
    const { ensureDefaultTeam } = await import('./teams');
    const { todayISO } = await import('../lib/dates');

    await runMigrations();
    await ensureDefaultTeam();
    const suffix = Date.now().toString(36);
    const agentName = `Claude ${suffix}`;

    // The migration seeds exactly one owner, and "me" finds it whatever it is called.
    const owners = await db
      .select()
      .from(schema.assignees)
      .innerJoin(schema.users, eq(schema.users.id, schema.assignees.userId))
      .where(eq(schema.users.role, 'owner'));
    assert.equal(owners.length, 1);
    assert.equal(await assignees.resolveAssignee(db, 'ME'), owners[0]!.assignees.id);

    // Words that mean "no one" unassign instead of creating an agent called "none".
    for (const word of ['none', 'Unassigned', 'null', '']) {
      assert.equal(await assignees.resolveAssignee(db, word), null, word);
    }
    await assert.rejects(() => assignees.createAgent('none'));
    await assert.rejects(() => assignees.createAgent('Me'));

    // An unknown name creates the agent once, even when two callers race, case-insensitively.
    const raced = await Promise.all([
      assignees.createAgent(agentName),
      assignees.createAgent(agentName.toUpperCase()),
    ]);
    assert.equal(raced[0].id, raced[1].id);
    const rows = await db
      .select()
      .from(schema.assignees)
      .where(sql`lower(${schema.assignees.name}) = ${agentName.toLowerCase()}`);
    assert.equal(rows.length, 1);
    const agentId = rows[0]!.id;
    await assert.rejects(() =>
      assignees.resolveAssignee(db, `No such ${suffix}`, { create: false }),
    );

    // Assign on create and update; both land in the history and the list filter.
    const issue = await issues.createIssue({ title: `assign ${suffix}`, assignee: agentName });
    assert.equal(issue.assignee?.id, agentId);
    const mine = await issues.updateIssue(issue.id, { assignee: 'me' });
    assert.equal(mine.assignee?.kind, 'person');
    assert.deepEqual(
      (await issues.listIssues({ assignee: 'me', query: `assign ${suffix}` })).map((i) => i.id),
      [issue.id],
    );
    await issues.updateIssue(issue.id, { assignee: agentName });
    assert.equal((await issues.updateIssue(issue.id, { assignee: 'none' })).assignee, null);
    await issues.updateIssue(issue.id, { assignee: agentName });

    // A recurring template carries its assignee onto the issues it spawns.
    const template = await recurring.createRecurringIssue({
      title: `repeat ${suffix}`,
      assignee: agentName,
      firstDueDate: todayISO(),
      intervalCount: 1,
      intervalUnit: 'week',
    });
    assert.equal(template.assignee?.id, agentId);
    const spawned = await issues.listIssues({ query: `repeat ${suffix}` });
    assert.equal(spawned[0]?.assignee?.id, agentId);

    // Deleting the agent unassigns its issues and says so in each timeline.
    await assignees.deleteAgent(agentId);
    const after = await issues.getIssue(issue.id);
    assert.equal(after.assignee, null);
    const last = after.history.filter((h) => h.field === 'assignee').at(-1);
    assert.equal(last?.to, null);
    assert.equal((last?.from as { name: string }).name, agentName);
    assert.equal((await issues.getIssue(spawned[0]!.id)).assignee, null);
  },
);
