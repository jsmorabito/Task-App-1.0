import assert from 'node:assert/strict';
import { test } from 'node:test';
import { USER, via } from '../test-actors';

// Runs against a real Postgres, so it is opt-in: point TEST_DATABASE_URL at a scratch database
// (never the real one — the name must say so). See recurring-issues.db.test.ts.
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && /test|scratch/i.test(new URL(url).pathname);

test(
  'label groups: exclusive labels, copies keep their group, moving in, deleting',
  { skip: !safe && 'set TEST_DATABASE_URL to a test/scratch database' },
  async () => {
    process.env.DATABASE_URL = url; // read when `db` is first imported, below
    const { runMigrations } = await import('../db/migrate');
    const { db, schema, pool } = await import('../db');
    const { eq, inArray } = await import('drizzle-orm');
    const { createIssue, getIssue, updateIssue } = await import('./issues');
    const { createTeam } = await import('./teams');
    const { createLabel, deleteLabel, listLabelsFor, listTeamLabels, updateLabel } =
      await import('./labels');

    await runMigrations();
    const k = (p: string) => `${p}${Math.floor(Math.random() * 9000 + 1000)}`.slice(0, 5);
    const team = await createTeam({ key: k('L'), name: 'Labels' }, USER);
    const other = await createTeam({ key: k('O'), name: 'Other' }, USER);
    const teamIds = [team.id, other.id];
    const names = async (ref: string) =>
      (await getIssue(ref, USER)).labels.map((l) => l.name).toSorted();

    try {
      const type = await createLabel({ teamId: team.id, name: 'Type', isGroup: true }, USER);
      const bug = await createLabel({ teamId: team.id, name: 'Bug', parentId: type.id }, USER);
      await createLabel({ teamId: team.id, name: 'Feature', parentId: type.id }, USER);
      await assert.rejects(
        createLabel({ teamId: team.id, name: 'bug' }, USER),
        /already has a label named "Bug"/,
      );
      await assert.rejects(
        createLabel({ teamId: team.id, name: 'Nested', isGroup: true, parentId: type.id }, USER),
        /cannot be inside another group/,
      );

      // A group's labels are exclusive: the last one listed wins. A group itself can't be applied.
      const issue = await createIssue(
        { teamId: team.id, title: 'a', labels: ['Bug', 'Feature'] },
        USER,
      );
      assert.deepEqual(await names(issue.id), ['Feature']);
      await updateIssue(issue.id, { labels: ['Feature', 'Bug', 'Docs'] }, USER);
      assert.deepEqual(await names(issue.id), ['Bug', 'Docs']);
      await assert.rejects(updateIssue(issue.id, { labels: ['Type'] }, USER), /is a label group/);
      // A connector's (Obsidian's) group name is dropped, not allowed to block the rest of the sync.
      await updateIssue(
        issue.id,
        { title: 'from a note', labels: ['Type', 'Bug', 'Docs'] },
        via('obsidian'),
      );
      assert.equal((await getIssue(issue.id, USER)).title, 'from a note');
      assert.deepEqual(await names(issue.id), ['Bug', 'Docs']);

      // Re-setting the labels keeps when an unchanged one was applied ("Last applied").
      const appliedAt = async (name: string) =>
        (await listTeamLabels(team.id, USER)).find((l) => l.name === name)!.lastAppliedAt;
      const bugApplied = await appliedAt('Bug');
      assert.ok(bugApplied);
      await updateIssue(issue.id, { labels: ['Bug', 'Docs'] }, USER);
      assert.deepEqual(await appliedAt('Bug'), bugApplied);

      // Counts: a group's is its labels'.
      const counts = Object.fromEntries(
        (await listTeamLabels(team.id, USER)).map((l) => [l.name, l.issueCount]),
      );
      assert.deepEqual(counts, { Bug: 1, Docs: 1, Feature: 0, Type: 1 });

      // Another team picking a grouped label gets a copy inside its own group of that name.
      assert.ok(
        (await listLabelsFor(db, other.id, USER)).some((l) => l.name === 'Type' && l.isGroup),
      );
      const elsewhere = await createIssue({ teamId: other.id, title: 'b', labels: ['Bug'] }, USER);
      const [copy] = (await getIssue(elsewhere.id, USER)).labels;
      assert.notEqual(copy!.id, bug.id);
      const [otherGroup] = await db
        .select()
        .from(schema.labels)
        .where(eq(schema.labels.id, copy!.parentId!));
      assert.equal(otherGroup?.name, 'Type');
      assert.equal(otherGroup?.teamId, other.id);

      // A team move drops a label whose name is a group in the new team, rather than failing.
      const third = await createTeam({ key: k('M'), name: 'Mover' }, USER);
      teamIds.push(third.id);
      await createLabel({ teamId: third.id, name: 'Docs', isGroup: true }, USER);
      const moving = await createIssue(
        { teamId: team.id, title: 'c', labels: ['Docs', 'Bug'] },
        USER,
      );
      const moved = await updateIssue(moving.id, { teamId: third.id }, USER);
      assert.equal(moved.teamId, third.id);
      assert.deepEqual(await names(moving.id), ['Bug']);

      // Moving a label into a group is refused while an issue would hold two of its labels.
      const docs = (await listTeamLabels(team.id, USER)).find((l) => l.name === 'Docs')!;
      await assert.rejects(updateLabel({ id: docs.id, parentId: type.id }, USER), /are exclusive/);
      await updateIssue(issue.id, { labels: ['Docs'] }, USER);
      await updateLabel({ id: docs.id, parentId: type.id, name: 'Documentation' }, USER);
      assert.deepEqual(await names(issue.id), ['Documentation']);

      // Deleting a label takes it off its issues through the history; deleting a group ungroups.
      await deleteLabel(docs.id, USER);
      const after = await getIssue(issue.id, USER);
      assert.deepEqual(after.labels, []);
      assert.deepEqual(after.history.filter((h) => h.field === 'labels').at(-1)?.to, {
        added: [],
        removed: ['Documentation'],
      });
      await deleteLabel(type.id, USER);
      const left = await listTeamLabels(team.id, USER);
      assert.deepEqual(
        left.map((l) => [l.name, l.parentId]),
        [
          ['Bug', null],
          ['Feature', null],
        ],
      );
    } finally {
      await db.delete(schema.issues).where(inArray(schema.issues.teamId, teamIds));
      await db.delete(schema.teams).where(inArray(schema.teams.id, teamIds));
      await pool.end();
    }
  },
);
