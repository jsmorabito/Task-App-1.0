import assert from 'node:assert/strict';
import { test } from 'node:test';
import { USER } from '../test-actors';

// Runs against a real Postgres, so it is opt-in: point TEST_DATABASE_URL at a scratch database
// (never the real one — the name must say so). See recurring-issues.db.test.ts.
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && /test|scratch/i.test(new URL(url).pathname);

test(
  'team settings: statuses (add, rename, reorder, delete) and changing the identifier',
  { skip: !safe && 'set TEST_DATABASE_URL to a test/scratch database' },
  async () => {
    process.env.DATABASE_URL = url; // read when `db` is first imported, below
    const { runMigrations } = await import('../db/migrate');
    const { db, schema, pool } = await import('../db');
    const { eq } = await import('drizzle-orm');
    const { createIssue, deleteIssue, getIssue, updateIssue } = await import('./issues');
    const { createTeam, updateTeam } = await import('./teams');
    const { createState, deleteState, listStates, reorderStates, stateIssueCounts, updateState } =
      await import('./workflow-states');

    await runMigrations();
    const k = (p: string) => `${p}${Math.floor(Math.random() * 9000 + 1000)}`.slice(0, 5);
    const team = await createTeam({ key: k('S'), name: 'Statuses' }, USER);
    const taken = await createTeam({ key: k('T'), name: 'Taken' }, USER);
    const names = async () => (await listStates(team.id, USER)).map((s) => `${s.type}:${s.name}`);

    try {
      // A new status lands at the end of its type's group, not at the end of the list.
      const review = await createState(
        { teamId: team.id, name: 'In Review', type: 'started' },
        USER,
      );
      assert.deepEqual(await names(), [
        'backlog:Backlog',
        'unstarted:Todo',
        'started:In Progress',
        'started:In Review',
        'completed:Done',
        'canceled:Canceled',
      ]);
      await assert.rejects(
        createState({ teamId: team.id, name: 'in review', type: 'started' }, USER),
        /already has a status named "In Review"/,
      );

      // Reordering can't pull a status out of its group: the order is re-sorted by type.
      const states = await listStates(team.id, USER);
      const ids = states.map((s) => s.id);
      await reorderStates(
        {
          teamId: team.id,
          ids: [review.id, ...ids.filter((id) => id !== review.id)],
        },
        USER,
      );
      assert.deepEqual((await names()).slice(2, 4), ['started:In Review', 'started:In Progress']);
      await assert.rejects(
        reorderStates({ teamId: team.id, ids: ids.slice(1) }, USER),
        /exactly once/,
      );

      // Renaming: issues keep their status; names stay unique case-insensitively.
      const issue = await createIssue({ teamId: team.id, title: 'a', stateId: review.id }, USER);
      await updateState({ id: review.id, name: 'Code Review' }, USER);
      assert.equal((await getIssue(issue.id, USER)).state.name, 'Code Review');
      await assert.rejects(updateState({ id: review.id, name: 'done' }, USER), /already has/);

      // Deleting moves the issues (trashed ones too) through the history; a change of type
      // restamps completedAt.
      const trashed = await createIssue({ teamId: team.id, title: 'b', stateId: review.id }, USER);
      await deleteIssue(trashed.id, USER);
      const done = states.find((s) => s.type === 'completed')!;
      assert.deepEqual(await stateIssueCounts(team.id, USER), { [review.id]: 1 });
      await deleteState({ id: review.id, replacementId: done.id }, USER);
      const moved = await getIssue(issue.id, USER);
      assert.equal(moved.state.id, done.id);
      assert.ok(moved.completedAt);
      const statusRows = moved.history.filter((h) => h.field === 'status');
      assert.deepEqual(statusRows.at(-1)?.to, { name: 'Done', type: 'completed' });
      const [stillTrashed] = await db
        .select({ stateId: schema.issues.stateId })
        .from(schema.issues)
        .where(eq(schema.issues.id, trashed.id));
      assert.equal(stillTrashed!.stateId, done.id);
      assert.equal((await names()).length, 5);

      // The last status of a type can't go; the replacement must be another of the team's.
      await assert.rejects(
        deleteState({ id: done.id, replacementId: states[0]!.id }, USER),
        /at least one completed/,
      );
      const extra = await createState(
        { teamId: team.id, name: 'Shipped', type: 'completed' },
        USER,
      );
      await assert.rejects(
        deleteState({ id: extra.id, replacementId: extra.id }, USER),
        /another status/,
      );

      // A new identifier renames every issue; the old identifier still resolves.
      const oldIdentifier = moved.identifier;
      const newKey = k('N');
      await updateTeam({ id: team.id, key: newKey, name: 'Renamed' }, USER);
      const renamed = await getIssue(oldIdentifier, USER);
      assert.equal(renamed.id, issue.id);
      assert.equal(renamed.identifier, `${newKey}-${moved.number}`);
      const teamRow = renamed.history.filter((h) => h.field === 'team').at(-1);
      // Written before the rename, so both sides carry the old name: "changed the identifier".
      assert.deepEqual(teamRow?.from, {
        key: team.key,
        name: 'Statuses',
        identifier: oldIdentifier,
      });
      assert.deepEqual(teamRow?.to, {
        key: newKey,
        name: 'Statuses',
        identifier: renamed.identifier,
      });
      await assert.rejects(
        updateTeam({ id: team.id, key: taken.key.toLowerCase() }, USER),
        /already in use/,
      );
      await updateIssue(oldIdentifier, { title: 'still editable by the old id' }, USER);
    } finally {
      await db.delete(schema.issues).where(eq(schema.issues.teamId, team.id));
      await db.delete(schema.teams).where(eq(schema.teams.id, team.id));
      await db.delete(schema.teams).where(eq(schema.teams.id, taken.id));
      await pool.end();
    }
  },
);
