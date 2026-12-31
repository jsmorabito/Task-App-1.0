import assert from 'node:assert/strict';
import { test } from 'node:test';
import { USER } from '../test-actors';

// Opt-in, like project-activity.db.test.ts: TEST_DATABASE_URL must name a test/scratch database.
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && /test|scratch/i.test(new URL(url).pathname);

test(
  'project goal and next actions',
  { skip: !safe && 'set TEST_DATABASE_URL to a test/scratch database' },
  async () => {
    process.env.DATABASE_URL = url; // read when `db` is first imported, below
    const { runMigrations } = await import('../db/migrate');
    const { db, schema, pool } = await import('../db');
    const { eq, inArray } = await import('drizzle-orm');
    const { createProjectInput, updateProjectInput } = await import('./schemas');
    const projects = await import('./projects');
    const { createIssue, updateIssue, deleteIssue } = await import('./issues');
    const { createMilestone } = await import('./milestones');
    const { createTeam, ensureDefaultTeam } = await import('./teams');

    await runMigrations();
    await ensureDefaultTeam(USER);
    const tag = Math.random()
      .toString(36)
      .replace(/[^a-z]/g, '')
      .slice(0, 3)
      .toUpperCase();
    const team = await createTeam({ key: `N${tag}`, name: 'Next' }, USER);
    const inTeam = { teamId: team.id };
    const projectIds: string[] = [];
    const project = async (name: string, status: 'started' | 'paused', targetDate?: string) => {
      const p = await projects.createProject({ name: `${name} ${tag}`, status, targetDate }, USER);
      projectIds.push(p.id);
      return p;
    };
    const find = async (id: string) =>
      (await projects.listNextActions(USER)).find((p) => p.id === id);

    try {
      // Goal: create, trim, clear, too long, untouched by a name-only update.
      const parsed = createProjectInput.parse({ name: `Goal ${tag}`, goal: '  Ship v1  ' });
      const withGoal = await projects.createProject(parsed, USER);
      projectIds.push(withGoal.id);
      assert.equal(withGoal.goal, 'Ship v1');
      assert.equal(
        (await projects.updateProject(withGoal.id, { name: `Renamed ${tag}` }, USER)).goal,
        'Ship v1',
      );
      const cleared = updateProjectInput.parse({ goal: '   ' });
      assert.equal((await projects.updateProject(withGoal.id, cleared, USER)).goal, null);
      assert.equal(
        createProjectInput.safeParse({ name: 'x', goal: 'a'.repeat(201) }).success,
        false,
      );
      assert.equal(createProjectInput.safeParse({ name: 'x', goal: 'a\nb' }).success, false);

      // Only started projects, by target date (none last) then name.
      const p = await project('Main', 'started', '2099-01-01');
      const paused = await project('Paused', 'paused');
      const empty = await project('Empty', 'started');
      const list = await projects.listNextActions(USER);
      assert.ok(!list.some((x) => x.id === paused.id));
      assert.ok(
        list.findIndex((x) => x.id === p.id) < list.findIndex((x) => x.id === empty.id),
        'dated project first',
      );

      // Backlog only → no next action, counted as backlog.
      await createIssue({ ...inTeam, title: 'parked 1', projectId: empty.id }, USER);
      await createIssue({ ...inTeam, title: 'parked 2', projectId: empty.id }, USER);
      const emptyRow = await find(empty.id);
      assert.equal(emptyRow?.nextAction, null);
      assert.equal(emptyRow?.eligible, 0);
      assert.equal(emptyRow?.backlog, 2);

      // Milestone order before priority; started beats both.
      const m1 = await createMilestone({ projectId: p.id, name: 'First' }, USER);
      const m2 = await createMilestone({ projectId: p.id, name: 'Second' }, USER);
      const urgentSecond = await createIssue(
        {
          ...inTeam,
          title: 'urgent in second',
          state: 'Todo',
          priority: 1,
          milestoneId: m2.id,
        },
        USER,
      );
      const lowFirst = await createIssue(
        {
          ...inTeam,
          title: 'low in first',
          state: 'Todo',
          priority: 4,
          milestoneId: m1.id,
        },
        USER,
      );
      let row = await find(p.id);
      assert.equal(row?.nextAction?.id, lowFirst.id);
      assert.equal(row?.nextAction?.milestone, 'First');
      assert.equal(row?.eligible, 2);

      const started = await createIssue(
        {
          ...inTeam,
          title: 'in progress',
          state: 'In Progress',
          projectId: p.id,
        },
        USER,
      );
      row = await find(p.id);
      assert.equal(row?.nextAction?.id, started.id);
      assert.equal(row?.nextAction?.state.type, 'started');

      // Trashed and canceled are skipped.
      await deleteIssue(started.id, USER);
      await updateIssue(lowFirst.id, { state: 'Canceled' }, USER);
      row = await find(p.id);
      assert.equal(row?.nextAction?.id, urgentSecond.id);

      // Completing with doneStateId promotes the next one (here: none left).
      const done = row!.nextAction!.doneStateId!;
      const [doneState] = await db
        .select()
        .from(schema.workflowStates)
        .where(eq(schema.workflowStates.id, done));
      assert.equal(doneState?.type, 'completed');
      assert.equal(doneState?.teamId, team.id);
      const later = await createIssue(
        {
          ...inTeam,
          title: 'later',
          state: 'Todo',
          projectId: p.id,
        },
        USER,
      );
      await updateIssue(urgentSecond.id, { stateId: done }, USER);
      row = await find(p.id);
      assert.equal(row?.nextAction?.id, later.id);

      // Quick-add lands in an unstarted state of the project's newest issue's team.
      const added = await projects.addProjectIssue(
        {
          projectId: empty.id,
          title: 'Call the venue',
        },
        USER,
      );
      assert.equal(added.state.type, 'unstarted');
      assert.equal(added.teamId, team.id);
      assert.equal((await find(empty.id))?.nextAction?.id, added.id);
    } finally {
      await db.delete(schema.issues).where(eq(schema.issues.teamId, team.id));
      await db.delete(schema.projects).where(inArray(schema.projects.id, projectIds));
      await db.delete(schema.teams).where(eq(schema.teams.id, team.id));
      await pool.end();
    }
  },
);
