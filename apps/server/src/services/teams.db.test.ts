import assert from 'node:assert/strict';
import { test } from 'node:test';
import { USER } from '../test-actors';

// Runs against a real Postgres, so it is opt-in: point TEST_DATABASE_URL at a scratch database
// (never the real one — the name must say so). See recurring-issues.db.test.ts.
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && /test|scratch/i.test(new URL(url).pathname);

test(
  'sub-teams: nesting, parent views, inherited labels, un-nesting',
  { skip: !safe && 'set TEST_DATABASE_URL to a test/scratch database' },
  async () => {
    process.env.DATABASE_URL = url; // read when `db` is first imported, below
    const { runMigrations } = await import('../db/migrate');
    const { db, schema, pool } = await import('../db');
    const { eq, inArray } = await import('drizzle-orm');
    const { createIssue, getIssue, listIssues } = await import('./issues');
    const { createTeam, listTeams, updateTeam } = await import('./teams');
    const { createRecurringIssue, deleteRecurringIssue } = await import('./recurring-issues');
    const { listLabelsFor } = await import('./labels');

    await runMigrations();
    // Unique keys per run, so the test can be re-run against the same scratch database.
    const k = (p: string) => `${p}${Math.floor(Math.random() * 900 + 100)}`.slice(0, 5);
    const parent = await createTeam({ key: k('P'), name: 'Parent' }, USER);
    const child = await createTeam({ key: k('C'), name: 'Child', parentId: parent.id }, USER);
    const grandchild = await createTeam(
      { key: k('G'), name: 'Grandchild', parentId: child.id },
      USER,
    );
    const ids = [parent.id, child.id, grandchild.id];

    try {
      const order = (await listTeams(USER)).filter((t) => ids.includes(t.id));
      assert.deepEqual(
        order.map((t) => [t.id, t.depth]),
        [
          [parent.id, 0],
          [child.id, 1],
          [grandchild.id, 2],
        ],
      );

      // Cycles are rejected.
      await assert.rejects(
        updateTeam({ id: parent.id, parentId: grandchild.id }, USER),
        /own sub-teams/,
      );

      // A parent's label is reused by its sub-teams (nearest team wins); a new name is the
      // sub-team's own.
      const onParent = await createIssue(
        { teamId: parent.id, title: 'p', labels: ['shared'] },
        USER,
      );
      const onChild = await createIssue(
        {
          teamId: grandchild.id,
          title: 'g',
          labels: ['shared', 'mine'],
        },
        USER,
      );
      const shared = onParent.labels[0]!;
      const byName = Object.fromEntries(onChild.labels.map((l) => [l.name, l]));
      assert.equal(byName.shared!.id, shared.id);
      assert.equal(byName.mine!.teamId, grandchild.id);
      const template = await createRecurringIssue(
        {
          teamId: grandchild.id,
          title: 'r',
          labels: ['shared'],
          firstDueDate: '2099-01-01',
          intervalCount: 1,
          intervalUnit: 'week',
        },
        USER,
      );

      // Parent views include sub-teams at any depth, unless asked not to.
      const inParent = (await listIssues({ teamId: parent.id }, USER)).map((i) => i.id);
      assert.ok(inParent.includes(onParent.id) && inParent.includes(onChild.id));
      const onlyParent = await listIssues({ teamKey: parent.key, includeSubTeams: false }, USER);
      assert.deepEqual(
        onlyParent.map((i) => i.id),
        [onParent.id],
      );

      // Un-nesting the middle team: the grandchild moves with it, and loses access to the
      // parent's labels — the one it uses becomes its own copy, the parent's issue keeps the
      // original.
      await updateTeam({ id: child.id, parentId: null }, USER);
      const after = await getIssue(onChild.id, USER);
      const copy = after.labels.find((l) => l.name === 'shared')!;
      assert.equal(copy.teamId, grandchild.id);
      assert.notEqual(copy.id, shared.id);
      assert.equal(copy.color, shared.color);
      assert.equal((await getIssue(onParent.id, USER)).labels[0]!.id, shared.id);
      const [templateLabel] = await db
        .select()
        .from(schema.recurringIssueLabels)
        .where(eq(schema.recurringIssueLabels.recurringIssueId, template.id));
      assert.equal(templateLabel!.labelId, copy.id);
      await deleteRecurringIssue(template.id, USER);

      // Depth cap: five levels. Re-nested, the hierarchy is P > C > G > L4 > L5.
      await updateTeam({ id: child.id, parentId: parent.id }, USER);
      const l4 = await createTeam({ key: k('D'), name: 'L4', parentId: grandchild.id }, USER);
      ids.push(l4.id);
      const l5 = await createTeam({ key: k('E'), name: 'L5', parentId: l4.id }, USER);
      ids.push(l5.id);
      await assert.rejects(
        createTeam({ key: k('F'), name: 'L6', parentId: l5.id }, USER),
        /5 levels/,
      );
      const top = await createTeam({ key: k('T'), name: 'Top' }, USER);
      ids.push(top.id);
      await assert.rejects(updateTeam({ id: parent.id, parentId: top.id }, USER), /5 levels/);
      await updateTeam({ id: l4.id, parentId: top.id }, USER); // L4 > L5 under Top: 3 levels, fine

      // Another team's labels are offered too, one per name (the team's own chain wins); picking
      // one gives the team its own copy in the same color.
      const name = `elsewhere-${k('X')}`;
      const used = (await createIssue({ teamId: parent.id, title: 'e', labels: [name] }, USER))
        .labels[0]!;
      await db.update(schema.labels).set({ color: '#123456' }).where(eq(schema.labels.id, used.id));
      const offered = await listLabelsFor(db, top.id, USER);
      assert.deepEqual(
        offered.filter((l) => l.name === name).map((l) => l.id),
        [used.id],
      );
      assert.equal(offered.filter((l) => l.name === 'shared').length, 1);
      const picked = (await createIssue({ teamId: top.id, title: 't', labels: [name] }, USER))
        .labels[0]!;
      assert.equal(picked.teamId, top.id);
      assert.equal(picked.color, '#123456');
    } finally {
      await db.update(schema.teams).set({ parentId: null }).where(inArray(schema.teams.id, ids));
      await db.delete(schema.teams).where(inArray(schema.teams.id, ids));
      await pool.end();
    }
  },
);
