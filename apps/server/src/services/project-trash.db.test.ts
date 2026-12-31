import assert from 'node:assert/strict';
import { test } from 'node:test';
import { USER } from '../test-actors';

// Opt-in, like trash.db.test.ts: TEST_DATABASE_URL must name a test/scratch database.
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && /test|scratch/i.test(new URL(url).pathname);

test(
  'project trash: hidden, its issues detached and put back on restore, purged for good',
  { skip: !safe && 'set TEST_DATABASE_URL to a test/scratch database' },
  async () => {
    process.env.DATABASE_URL = url; // read when `db` is first imported, below
    const { runMigrations } = await import('../db/migrate');
    const { db, schema, pool } = await import('../db');
    const { eq } = await import('drizzle-orm');
    const issues = await import('./issues');
    const projects = await import('./projects');
    const { createMilestone } = await import('./milestones');
    const { addProjectComment } = await import('./project-activity');
    const { createInitiative, getInitiative, deleteInitiative } = await import('./initiatives');
    const { ensureDefaultTeam } = await import('./teams');

    await runMigrations();
    await ensureDefaultTeam(USER);
    const project = await projects.createProject({ name: 'Project trash test' }, USER);
    const other = await projects.createProject({ name: 'Project trash other' }, USER);
    const ids: string[] = [];
    let initiativeId: string | undefined;
    try {
      const milestone = await createMilestone({ projectId: project.id, name: 'M1' }, USER);
      const inMilestone = await issues.createIssue(
        {
          title: 'in milestone',
          milestoneId: milestone.id,
        },
        USER,
      );
      const plain = await issues.createIssue({ title: 'plain', projectId: project.id }, USER);
      const moved = await issues.createIssue({ title: 'moved', projectId: project.id }, USER);
      const trashed = await issues.createIssue({ title: 'trashed', projectId: project.id }, USER);
      await issues.deleteIssue(trashed.id, USER);
      ids.push(inMilestone.id, plain.id, moved.id, trashed.id);
      const initiative = await createInitiative(
        { name: 'Trash init', projectIds: [project.id] },
        USER,
      );
      initiativeId = initiative.id;

      const listed = async () => (await projects.listProjects({}, USER)).map((p) => p.id);
      assert.ok((await listed()).includes(project.id));

      const { unassignedIssues } = await projects.deleteProject(project.id, USER);
      assert.equal(unassignedIssues, 3);

      // Hidden: not listed, not readable, not writable, nothing can be attached to it…
      assert.ok(!(await listed()).includes(project.id));
      await assert.rejects(() => projects.getProject(project.id, USER), /in the trash/);
      await assert.rejects(
        () => projects.updateProject(project.id, { name: 'x' }, USER),
        /not found/,
      );
      await assert.rejects(() => projects.deleteProject(project.id, USER), /not found/);
      await assert.rejects(
        () => issues.createIssue({ title: 'x', projectId: project.id }, USER),
        /in the trash/,
      );
      await assert.rejects(
        () => issues.updateIssue(plain.id, { milestoneId: milestone.id }, USER),
        /in the trash/,
      );
      await assert.rejects(
        () => createMilestone({ projectId: project.id, name: 'x' }, USER),
        /trash/,
      );
      await assert.rejects(
        () => addProjectComment({ projectId: project.id, body: 'x' }, USER),
        /trash/,
      );
      assert.deepEqual((await getInitiative(initiative.id, USER)).projects, []);
      // …but its own page can still read it.
      const page = await projects.getProject(project.id, USER, { includeDeleted: true });
      assert.ok(page.deletedAt && page.purgeAt);
      assert.ok((await projects.listDeletedProjects(USER)).some((p) => p.id === project.id));

      // Its issues left it, the trashed one too.
      for (const id of ids) {
        const [row] = await db.select().from(schema.issues).where(eq(schema.issues.id, id));
        assert.equal(row!.projectId, null);
        assert.equal(row!.milestoneId, null);
      }

      // One is given another project meanwhile: it stays there on restore.
      await issues.updateIssue(moved.id, { projectId: other.id }, USER);

      await projects.restoreProject(project.id, USER);
      assert.ok((await listed()).includes(project.id));
      const back = await issues.getIssue(inMilestone.id, USER);
      assert.equal(back.projectId, project.id);
      assert.equal(back.milestoneId, milestone.id);
      assert.equal((await issues.getIssue(plain.id, USER)).projectId, project.id);
      assert.equal((await issues.getIssue(moved.id, USER)).projectId, other.id);
      const [trashedRow] = await db
        .select()
        .from(schema.issues)
        .where(eq(schema.issues.id, trashed.id));
      assert.equal(trashedRow!.projectId, project.id);
      assert.deepEqual(
        (await getInitiative(initiative.id, USER)).projects.map((p) => p.id),
        [project.id],
      );
      // An undo within the burst window leaves no project entries in the issue's history.
      const history = await db
        .select()
        .from(schema.issueHistory)
        .where(eq(schema.issueHistory.issueId, plain.id));
      assert.ok(!history.some((h) => h.field === 'project'));
      // Restoring a project that isn't in the trash is a no-op.
      await projects.restoreProject(project.id, USER);

      // Delete for good: only from the trash, and it takes the milestones with it.
      await assert.rejects(() => projects.purgeProject(project.id, USER), /trash before/);
      await projects.deleteProject(project.id, USER);
      await projects.purgeProject(project.id, USER);
      await assert.rejects(
        () => projects.getProject(project.id, USER, { includeDeleted: true }),
        /not found/,
      );
      assert.equal(
        (
          await db
            .select()
            .from(schema.projectMilestones)
            .where(eq(schema.projectMilestones.id, milestone.id))
        ).length,
        0,
      );
      assert.equal((await issues.getIssue(plain.id, USER)).projectId, null);

      // A create racing a trash waits for it, then refuses (rather than landing in the trash).
      const racing = await projects.createProject({ name: 'Project trash race' }, USER);
      const client = await pool.connect();
      try {
        await client.query('begin');
        await client.query('select 1 from projects where id = $1 for update', [racing.id]);
        let settled = false;
        const create = issues
          .createIssue({ title: 'race', projectId: racing.id }, USER)
          .finally(() => {
            settled = true;
          });
        await new Promise((r) => setTimeout(r, 300));
        assert.equal(settled, false, 'the check waits for the lock');
        await client.query('update projects set deleted_at = now() where id = $1', [racing.id]);
        await client.query('commit');
        await assert.rejects(() => create, /in the trash/);
      } finally {
        client.release();
        await projects.purgeProject(racing.id, USER);
      }

      // The retention sweep purges old ones only.
      await projects.deleteProject(other.id, USER);
      assert.equal(await projects.purgeDeletedProjectsEverywhere(), 0);
      const later = new Date(Date.now() + (issues.TRASH_RETENTION_DAYS + 1) * 86_400_000);
      assert.ok((await projects.purgeDeletedProjectsEverywhere(later)) >= 1);
      await assert.rejects(
        () => projects.getProject(other.id, USER, { includeDeleted: true }),
        /found/,
      );
    } finally {
      if (initiativeId) await deleteInitiative(initiativeId, USER).catch(() => {});
      for (const id of ids) await db.delete(schema.issues).where(eq(schema.issues.id, id));
      for (const p of [project, other]) {
        await projects.deleteProject(p.id, USER).catch(() => {});
        await projects.purgeProject(p.id, USER).catch(() => {});
      }
      await pool.end();
    }
  },
);
