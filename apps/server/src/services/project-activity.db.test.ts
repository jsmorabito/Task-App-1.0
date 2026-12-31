import assert from 'node:assert/strict';
import { test } from 'node:test';
import { USER, via } from '../test-actors';

// Runs against a real Postgres, so it is opt-in: point TEST_DATABASE_URL at a scratch database
// (never the real one — the name must say so), e.g.
//   docker exec taskapp-db psql -U postgres -c 'create database taskapp_test'
//   TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5434/taskapp_test pnpm test
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && /test|scratch/i.test(new URL(url).pathname);

test(
  'project activity: progress snapshots and cascade',
  { skip: !safe && 'set TEST_DATABASE_URL to a test/scratch database' },
  async () => {
    process.env.DATABASE_URL = url; // read when `db` is first imported, below
    const { ownerUser } = await import('./users');
    const { runMigrations } = await import('../db/migrate');
    const { db, schema, pool } = await import('../db');
    const { eq } = await import('drizzle-orm');
    const { createIssue, updateIssue } = await import('./issues');
    const { createProject, deleteProject, purgeProject } = await import('./projects');
    const { ensureDefaultTeam } = await import('./teams');
    const {
      addProjectComment,
      deleteProjectUpdate,
      getComposerContext,
      listProjectActivity,
      postProjectUpdate,
    } = await import('./project-activity');

    await runMigrations();
    await ensureDefaultTeam(USER);
    const project = await createProject({ name: 'Activity test' }, USER);
    try {
      const a = await createIssue({ title: 'a', projectId: project.id }, USER);
      const b = await createIssue({ title: 'b', projectId: project.id }, USER);
      await createIssue({ title: 'c', projectId: project.id }, USER);

      assert.deepEqual(await getComposerContext(project.id, USER), {
        progress: 0,
        lastUpdate: null,
      });

      const first = await postProjectUpdate(
        {
          projectId: project.id,
          health: 'on_track',
          body: '',
        },
        USER,
      );
      assert.equal(first.progress, 0);
      assert.equal(first.previousProgress, null);
      assert.equal(first.previousAt, null);

      // 1 of 2 non-canceled issues completed; the canceled one doesn't count.
      await updateIssue(a.id, { state: 'Done' }, USER);
      await updateIssue(b.id, { state: 'Canceled' }, USER);
      const comment = await addProjectComment({ projectId: project.id, body: 'hi' }, via('mcp'));
      // The feed orders by the millisecond, and a fast machine fits both posts in one.
      await new Promise((done) => setTimeout(done, 5));
      const second = await postProjectUpdate(
        { projectId: project.id, health: 'at_risk', body: 'late' },
        via('mcp'),
      );
      assert.equal(second.progress, 50);
      assert.equal(second.previousProgress, 0);
      assert.deepEqual(second.previousAt, first.createdAt);
      assert.equal(second.source, 'mcp');
      assert.deepEqual(await getComposerContext(project.id, USER), {
        progress: 50,
        lastUpdate: { progress: 50, createdAt: second.createdAt },
      });

      const feed = await listProjectActivity(project.id, USER);
      assert.deepEqual(
        feed.map((e) => e.id),
        [second.id, comment.id, first.id],
      );

      // The delta stays what it was when the earlier update is deleted.
      await deleteProjectUpdate(first.id, await ownerUser(USER));
      const kept = (await listProjectActivity(project.id, USER)).find((e) => e.id === second.id);
      assert.equal(kept?.kind === 'update' && kept.row.previousProgress, 0);

      // A missing project is a 404 (NotFoundError), not a raw FK error.
      const missing = crypto.randomUUID();
      await assert.rejects(
        () => postProjectUpdate({ projectId: missing, health: 'on_track', body: '' }, USER),
        /not found/,
      );
      await assert.rejects(
        () => addProjectComment({ projectId: missing, body: 'x' }, USER),
        /not found/,
      );
      await assert.rejects(() => listProjectActivity(missing, USER), /not found/);
    } finally {
      await deleteProject(project.id, USER);
      await purgeProject(project.id, USER);
    }
    // Deleting the project for good deletes its entries.
    assert.equal(
      await db.$count(schema.projectUpdates, eq(schema.projectUpdates.projectId, project.id)),
      0,
    );
    assert.equal(
      await db.$count(schema.projectComments, eq(schema.projectComments.projectId, project.id)),
      0,
    );
    await pool.end();
  },
);
