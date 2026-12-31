import assert from 'node:assert/strict';
import { test } from 'node:test';
import { USER } from '../test-actors';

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
    const { and, eq, sql } = await import('drizzle-orm');
    const { ownerActor } = await import('./actor');
    const assignees = await import('./assignees');
    const issues = await import('./issues');
    const recurring = await import('./recurring-issues');
    const { ensureDefaultTeam } = await import('./teams');
    const { todayISO } = await import('../lib/dates');

    await runMigrations();
    await ensureDefaultTeam(USER);
    const suffix = Date.now().toString(36);
    const agentName = `Claude ${suffix}`;

    const me = await ownerActor('user', USER);

    // The migration seeds exactly one owner; "me" is whoever acts, and nobody for an automation.
    await assert.rejects(assignees.resolveAssignee(db, 'me', USER), /needs a person/);
    const owners = await db
      .select()
      .from(schema.assignees)
      .innerJoin(schema.users, eq(schema.users.id, schema.assignees.userId))
      .where(
        and(
          eq(schema.users.isServerOwner, true),
          eq(schema.assignees.workspaceId, USER.workspaceId),
        ),
      );
    assert.equal(owners.length, 1);
    assert.equal(await assignees.resolveAssignee(db, 'ME', me), owners[0]!.assignees.id);

    // Words that mean "no one" unassign instead of creating an agent called "none".
    for (const word of ['none', 'Unassigned', 'null', '']) {
      assert.equal(await assignees.resolveAssignee(db, word, USER), null, word);
    }
    await assert.rejects(() => assignees.createAgent('none', USER));
    await assert.rejects(() => assignees.createAgent('Me', USER));

    // An unknown name creates the agent once, even when two callers race, case-insensitively.
    const raced = await Promise.all([
      assignees.createAgent(agentName, USER),
      assignees.createAgent(agentName.toUpperCase(), USER),
    ]);
    assert.equal(raced[0].id, raced[1].id);
    const rows = await db
      .select()
      .from(schema.assignees)
      .where(sql`lower(${schema.assignees.name}) = ${agentName.toLowerCase()}`);
    assert.equal(rows.length, 1);
    const agentId = rows[0]!.id;
    await assert.rejects(() =>
      assignees.resolveAssignee(db, `No such ${suffix}`, USER, { create: false }),
    );

    // Assign on create and update; both land in the history and the list filter.
    const issue = await issues.createIssue({ title: `assign ${suffix}`, assignee: agentName }, me);
    assert.equal(issue.assignee?.id, agentId);
    const mine = await issues.updateIssue(issue.id, { assignee: 'me' }, me);
    assert.equal(mine.assignee?.kind, 'person');
    assert.deepEqual(
      (await issues.listIssues({ assignee: 'me', query: `assign ${suffix}` }, me)).map((i) => i.id),
      [issue.id],
    );
    await issues.updateIssue(issue.id, { assignee: agentName }, me);
    assert.equal((await issues.updateIssue(issue.id, { assignee: 'none' }, me)).assignee, null);
    await issues.updateIssue(issue.id, { assignee: agentName }, me);

    // A recurring template carries its assignee onto the issues it spawns.
    const template = await recurring.createRecurringIssue(
      {
        title: `repeat ${suffix}`,
        assignee: agentName,
        firstDueDate: todayISO(),
        intervalCount: 1,
        intervalUnit: 'week',
      },
      me,
    );
    assert.equal(template.assignee?.id, agentId);
    const spawned = await issues.listIssues({ query: `repeat ${suffix}` }, USER);
    assert.equal(spawned[0]?.assignee?.id, agentId);

    // Deleting the agent unassigns its issues and says so in each timeline.
    await assignees.deleteAgent(agentId, me);
    const after = await issues.getIssue(issue.id, USER);
    assert.equal(after.assignee, null);
    const last = after.history.filter((h) => h.field === 'assignee').at(-1);
    assert.equal(last?.to, null);
    assert.equal((last?.from as { name: string }).name, agentName);
    assert.equal((await issues.getIssue(spawned[0]!.id, USER)).assignee, null);
  },
);
