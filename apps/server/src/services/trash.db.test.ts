import assert from 'node:assert/strict';
import { test } from 'node:test';
import { owner, USER, via } from '../test-actors';

// Opt-in, like project-activity.db.test.ts: TEST_DATABASE_URL must name a test/scratch database.
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && /test|scratch/i.test(new URL(url).pathname);

test(
  'issue trash: hidden everywhere, restorable, purged after the retention',
  { skip: !safe && 'set TEST_DATABASE_URL to a test/scratch database' },
  async () => {
    process.env.DATABASE_URL = url; // read when `db` is first imported, below
    const { runMigrations } = await import('../db/migrate');
    const { db, schema, pool } = await import('../db');
    const { eq } = await import('drizzle-orm');
    const issues = await import('./issues');
    const { createProject, deleteProject, purgeProject } = await import('./projects');
    const { projectProgress } = await import('./project-activity');
    const { listInbox } = await import('./inbox');
    const { listCalendarEntries } = await import('./calendar');
    const { ensureDefaultTeam } = await import('./teams');

    await runMigrations();
    await ensureDefaultTeam(USER);
    const project = await createProject({ name: 'Trash test' }, USER);
    try {
      const parent = await issues.createIssue(
        {
          title: 'parent',
          projectId: project.id,
          dueDate: '2099-01-01',
        },
        USER,
      );
      const child = await issues.createIssue(
        { title: 'child', parentRef: parent.identifier },
        USER,
      );
      // Something other than the owner touched it, so it is in the inbox.
      await issues.addComment(parent.id, 'from Claude', await owner('mcp'));
      const done = await issues.createIssue({ title: 'done', projectId: project.id }, USER);
      await issues.updateIssue(done.id, { state: 'Done' }, USER);

      const listed = async () => (await issues.listIssues({ limit: 1000 }, USER)).map((i) => i.id);
      const inInbox = async () =>
        (await listInbox(await owner())).some((r) => r.issue.id === parent.id);
      const inCalendar = async () =>
        (await listCalendarEntries(USER)).some((i) => i.identifier === parent.identifier);

      assert.ok((await listed()).includes(parent.id));
      assert.ok(await inInbox());
      assert.ok(await inCalendar());
      assert.equal(await projectProgress(db, project.id), 50);

      await issues.deleteIssue(parent.identifier, USER);

      // Gone from every view…
      assert.ok(!(await listed()).includes(parent.id));
      assert.ok(!(await inInbox()));
      assert.ok(!(await inCalendar()));
      assert.equal(await projectProgress(db, project.id), 100);
      assert.equal((await issues.getIssue(child.id, USER)).parent, null);
      // …not editable, not deletable twice, not a parent…
      await assert.rejects(() => issues.getIssue(parent.id, USER), /in the trash/);
      await assert.rejects(
        () => issues.updateIssue(parent.id, { title: 'x' }, USER),
        /in the trash/,
      );
      await assert.rejects(() => issues.addComment(parent.id, 'x', USER), /in the trash/);
      await assert.rejects(() => issues.deleteIssue(parent.id, USER), /in the trash/);
      await assert.rejects(
        () => issues.createIssue({ title: 'y', parentRef: parent.identifier }, USER),
        /in the trash/,
      );
      // …but its page still opens, and it is in the trash with its purge date.
      const trashed = await issues.getIssue(parent.id, USER, { includeDeleted: true });
      assert.ok(trashed.deletedAt);
      assert.equal(trashed.history.at(-1)?.field, 'deleted');
      const [entry] = (await issues.listDeletedIssues(USER)).filter((i) => i.id === parent.id);
      assert.equal(
        entry!.purgeAt.getTime() - entry!.deletedAt.getTime(),
        issues.TRASH_RETENTION_DAYS * 86_400_000,
      );
      // Permanent deletion only goes through the trash.
      await assert.rejects(() => issues.purgeIssue(child.id, USER), /trash before/);

      // Restoring brings everything back, comments and the parent link included; undoing one's
      // own delete right away leaves no trace in the history.
      const restored = await issues.restoreIssue(parent.identifier, USER);
      assert.equal(restored.deletedAt, null);
      assert.equal(restored.comments.length, 1);
      assert.ok(!restored.history.some((h) => h.field === 'deleted' || h.field === 'restored'));
      assert.equal((await issues.getIssue(child.id, USER)).parent?.id, parent.id);
      assert.ok(await inInbox());
      assert.equal(await projectProgress(db, project.id), 50);
      // Restoring an issue that isn't in the trash is a no-op.
      await issues.restoreIssue(parent.id, USER);

      // The purge takes only what has been in the trash past the retention.
      await issues.deleteIssue(parent.id, USER);
      await issues.deleteIssue(done.id, USER);
      const old = new Date(Date.now() - (issues.TRASH_RETENTION_DAYS + 1) * 86_400_000);
      await db.update(schema.issues).set({ deletedAt: old }).where(eq(schema.issues.id, parent.id));
      assert.equal(await issues.purgeDeletedIssuesEverywhere(), 1);
      await assert.rejects(
        () => issues.getIssue(parent.id, USER, { includeDeleted: true }),
        /not found/,
      );
      assert.equal((await issues.getIssue(child.id, USER)).parentId, null);
      await issues.purgeIssue(done.id, USER);
      await assert.rejects(
        () => issues.getIssue(done.id, USER, { includeDeleted: true }),
        /not found/,
      );
      await issues.deleteIssue(child.id, USER);
      await issues.purgeIssue(child.id, USER);
    } finally {
      await deleteProject(project.id, USER);
      await purgeProject(project.id, USER);
      await pool.end();
    }
  },
);
