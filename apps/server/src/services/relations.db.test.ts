import assert from 'node:assert/strict';
import { test } from 'node:test';
import { USER, via } from '../test-actors';

// Opt-in, like project-activity.db.test.ts: TEST_DATABASE_URL must name a test/scratch database.
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && /test|scratch/i.test(new URL(url).pathname);

test(
  'issue relations: both sides, replace, trash, team move, duplicate, history',
  { skip: !safe && 'set TEST_DATABASE_URL to a test/scratch database' },
  async () => {
    process.env.DATABASE_URL = url; // read when `db` is first imported, below
    const { runMigrations } = await import('../db/migrate');
    const { db, schema, pool } = await import('../db');
    const { inArray } = await import('drizzle-orm');
    const issues = await import('./issues');
    const rel = await import('./relations');
    const { ensureDefaultTeam, createTeam } = await import('./teams');

    await runMigrations();
    await ensureDefaultTeam(USER);
    const a = await issues.createIssue({ title: 'blocked one' }, USER);
    const b = await issues.createIssue({ title: 'blocker' }, USER);
    const c = await issues.createIssue({ title: 'dupe', state: 'Todo' }, USER);
    const ids = [a.id, b.id, c.id];
    const team = await createTeam({ key: `R${Date.now() % 10000}`, name: 'Relations test' }, USER);
    const relations = async (ref: string) => (await issues.getIssue(ref, USER)).relations;
    const history = async (ref: string) =>
      (await issues.getIssue(ref, USER)).history.filter((h) => h.field === 'relation');
    try {
      // Blocked by, seen from both sides; refs may be identifiers.
      await rel.addRelation({ ref: a.identifier, kind: 'blockedBy', otherRef: b.identifier }, USER);
      assert.deepEqual(
        (await relations(a.id)).blockedBy.map((r) => r.identifier),
        [b.identifier],
      );
      assert.deepEqual(
        (await relations(b.id)).blocking.map((r) => r.identifier),
        [a.identifier],
      );
      assert.equal(((await history(a.id))[0]?.to as { kind: string }).kind, 'blockedBy');
      assert.deepEqual(
        { ...((await history(b.id))[0]?.to as object), title: undefined },
        { kind: 'blocking', issueId: a.id, identifier: a.identifier, title: undefined },
      );

      // The same relation from the other side is a no-op: no new history.
      await rel.addRelation({ ref: b.id, kind: 'blocking', otherRef: a.id }, USER);
      assert.equal((await history(a.id)).length, 1);

      // Self is refused.
      await assert.rejects(
        () => rel.addRelation({ ref: a.id, kind: 'related', otherRef: a.id }, USER),
        /itself/,
      );

      // A new kind replaces the old (the user's own add within 5 min is erased, not "removed").
      await rel.addRelation({ ref: b.id, kind: 'related', otherRef: a.id }, USER);
      const replaced = await relations(a.id);
      assert.equal(replaced.blockedBy.length, 0);
      assert.deepEqual(
        replaced.related.map((r) => r.id),
        [b.id],
      );
      const [only] = await history(a.id);
      assert.equal((await history(a.id)).length, 1);
      assert.equal((only?.to as { kind: string }).kind, 'related');

      // A trashed issue's relations are hidden, and come back on restore.
      await issues.deleteIssue(b.id, USER);
      assert.equal((await relations(a.id)).related.length, 0);
      await assert.rejects(
        () => rel.addRelation({ ref: a.id, kind: 'blocking', otherRef: b.id }, USER),
        /trash/,
      );
      await issues.restoreIssue(b.id, USER);
      assert.equal((await relations(a.id)).related.length, 1);

      // A team move shows the new identifier.
      const moved = await issues.updateIssue(b.id, { teamId: team.id }, USER);
      assert.deepEqual(
        (await relations(a.id)).related.map((r) => r.identifier),
        [moved.identifier],
      );

      // Removing one's own add right away leaves no trace — unless something happened in between
      // (b moved team), in which case the removal is recorded there.
      await rel.removeRelation({ ref: a.id, otherRef: b.id }, USER);
      assert.equal((await relations(a.id)).related.length, 0);
      assert.equal((await relations(b.id)).related.length, 0);
      assert.equal((await history(a.id)).length, 0);
      assert.deepEqual(
        (await history(b.id)).map((h) => [!!h.from, !!h.to]),
        [
          [false, true],
          [true, false],
        ],
      );

      // Another source's removal is recorded.
      await rel.addRelation({ ref: a.id, kind: 'blocking', otherRef: b.id }, via('mcp'));
      await rel.removeRelation({ ref: b.id, otherRef: a.id }, USER);
      const removed = await history(a.id);
      assert.equal(removed.length, 2);
      assert.equal(removed[1]?.to, null);
      assert.equal(removed[1]?.source, 'user');

      // A duplicate that is open is canceled; a done one is left alone.
      await rel.addRelation({ ref: c.id, kind: 'duplicateOf', otherRef: a.id }, USER);
      const dup = await issues.getIssue(c.id, USER);
      assert.equal(dup.state.type, 'canceled');
      assert.deepEqual(
        dup.relations.duplicateOf.map((r) => r.id),
        [a.id],
      );
      assert.deepEqual(
        (await relations(a.id)).duplicates.map((r) => r.id),
        [c.id],
      );
      await rel.removeRelation({ ref: c.id, otherRef: a.id }, USER);
      assert.equal((await issues.getIssue(c.id, USER)).state.type, 'canceled');
      await issues.updateIssue(b.id, { state: 'Done' }, USER);
      await rel.addRelation({ ref: b.id, kind: 'duplicateOf', otherRef: a.id }, USER);
      assert.equal((await issues.getIssue(b.id, USER)).state.type, 'completed');
    } finally {
      await db.delete(schema.issues).where(inArray(schema.issues.id, ids));
      await db.delete(schema.teams).where(inArray(schema.teams.id, [team.id]));
      await pool.end();
    }
  },
);
