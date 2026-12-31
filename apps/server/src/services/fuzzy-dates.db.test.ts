import assert from 'node:assert/strict';
import { test } from 'node:test';
import { USER } from '../test-actors';

// Opt-in, like project-activity.db.test.ts: TEST_DATABASE_URL must name a test/scratch database.
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && /test|scratch/i.test(new URL(url).pathname);

test(
  'fuzzy start/target dates on projects, initiatives and issues',
  { skip: !safe && 'set TEST_DATABASE_URL to a test/scratch database' },
  async () => {
    process.env.DATABASE_URL = url; // read when `db` is first imported, below
    const { runMigrations } = await import('../db/migrate');
    const { db, schema, pool } = await import('../db');
    const { eq, inArray } = await import('drizzle-orm');
    const { createIssueInput, updateIssueInput, createProjectInput } = await import('./schemas');
    const projects = await import('./projects');
    const initiatives = await import('./initiatives');
    const { createIssue, getIssue, updateIssue } = await import('./issues');
    const { createTeam, ensureDefaultTeam } = await import('./teams');

    await runMigrations();
    await ensureDefaultTeam(USER);
    const tag = Math.random()
      .toString(36)
      .replace(/[^a-z]/g, '')
      .slice(0, 3)
      .toUpperCase();
    const team = await createTeam({ key: `F${tag}`, name: 'Fuzzy' }, USER);
    const inTeam = { teamId: team.id };
    const projectIds: string[] = [];
    const initiativeIds: string[] = [];

    try {
      // Projects: a range, stored as anchors, read back as tokens.
      const p = await projects.createProject(
        {
          name: `Range ${tag}`,
          status: 'started',
          startDate: '2026-06-29',
          targetDate: '2026-H2',
        },
        USER,
      );
      projectIds.push(p.id);
      assert.equal(p.startDate, '2026-06-29');
      assert.equal(p.targetDate, '2026-H2');
      assert.equal(p.targetResolution, 'half');
      const [raw] = await db.select().from(schema.projects).where(eq(schema.projects.id, p.id));
      assert.equal(raw!.targetDate, '2026-12-31', 'a target is anchored on its last day');
      assert.equal(raw!.startDate, '2026-06-29');
      const listed = (await projects.listProjects({}, USER)).find((x) => x.id === p.id);
      assert.equal(listed?.targetDate, '2026-H2');
      assert.equal((await projects.getProject(p.id, USER)).targetDate, '2026-H2');

      // An exact target keeps its meaning.
      const exact = await projects.createProject(
        {
          name: `Exact ${tag}`,
          targetDate: '2026-11-20',
        },
        USER,
      );
      projectIds.push(exact.id);
      assert.equal(exact.targetDate, '2026-11-20');
      assert.equal(exact.targetResolution, 'day');

      // Clearing the start keeps the target; start after target is rejected, even one-sided.
      const cleared = await projects.updateProject(p.id, { startDate: null }, USER);
      assert.equal(cleared.startDate, null);
      assert.equal(cleared.targetDate, '2026-H2');
      await assert.rejects(
        () => projects.updateProject(p.id, { startDate: '2027-01' }, USER),
        /start date must not be after/,
      );
      assert.equal((await projects.getProject(p.id, USER)).startDate, null, 'rolled back');
      await assert.rejects(
        () => projects.createProject({ name: 'x', startDate: '2027', targetDate: '2026-Q4' }, USER),
        /start date must not be after/,
      );
      const same = await projects.updateProject(
        p.id,
        {
          startDate: '2026-Q4',
          targetDate: '2026-Q4',
        },
        USER,
      );
      assert.equal(same.startDate, '2026-Q4');
      assert.equal(
        createProjectInput.safeParse({ name: 'x', targetDate: '2026-Q5' }).success,
        false,
      );

      // Initiatives: same, and their projects carry their tokens.
      const ini = await initiatives.createInitiative(
        {
          name: `Ini ${tag}`,
          startDate: '2026-Q3',
          targetDate: '2027',
          projectIds: [p.id],
        },
        USER,
      );
      initiativeIds.push(ini.id);
      assert.equal(ini.startDate, '2026-Q3');
      assert.equal(ini.targetDate, '2027');
      assert.equal(ini.targetResolution, 'year');
      assert.equal(ini.projects[0]?.targetDate, '2026-Q4');
      assert.equal(
        (await initiatives.listInitiatives({}, USER)).find((x) => x.id === ini.id)?.targetDate,
        '2027',
      );
      await assert.rejects(
        () => initiatives.updateInitiative(ini.id, { startDate: '2028-02-01' }, USER),
        /start date must not be after/,
      );
      assert.equal((await initiatives.getInitiative(ini.id, USER)).startDate, '2026-Q3');

      // Issues: a target that isn't a day, independent of the due date.
      const issue = await createIssue({ ...inTeam, title: 'Target', targetDate: '2026-11' }, USER);
      assert.equal(issue.targetDate, '2026-11');
      assert.equal(issue.targetResolution, 'month');
      assert.equal(
        createIssueInput.safeParse({ title: 'x', targetDate: '2026-11-12' }).success,
        false,
      );
      assert.equal(updateIssueInput.safeParse({ targetDate: '2026-11-12' }).success, false);
      await assert.rejects(
        () => updateIssue(issue.id, { targetDate: '2026-11-12' }, USER),
        /not a day/,
      );
      let after = await updateIssue(issue.id, { dueDate: '2026-12-15' }, USER);
      assert.equal(after.targetDate, '2026-11', 'due date leaves the target alone');
      after = await updateIssue(issue.id, { title: 'Renamed' }, USER);
      assert.equal(after.targetDate, '2026-11');
      after = await updateIssue(issue.id, { targetDate: '2026-Q4' }, USER);
      assert.equal(after.dueDate, '2026-12-15', 'target leaves the due date alone');
      // History: the burst of edits is one `target` entry, as tokens (the create recorded no
      // target change), erased when it ends where it started.
      const targetRows = <T extends { field: string }>(h: T[]) =>
        h.filter((e) => e.field === 'target');
      let history = targetRows((await getIssue(issue.id, USER)).history);
      assert.equal(history.length, 1);
      assert.deepEqual([history[0]!.from, history[0]!.to], ['2026-11', '2026-Q4']);
      after = await updateIssue(issue.id, { targetDate: null }, USER);
      assert.equal(after.targetDate, null);
      history = targetRows((await getIssue(issue.id, USER)).history);
      assert.deepEqual([history.length, history[0]!.from, history[0]!.to], [1, '2026-11', null]);
      await updateIssue(issue.id, { targetDate: '2026-11' }, USER);
      history = targetRows((await getIssue(issue.id, USER)).history);
      assert.equal(history.length, 0, 'back where it started within the burst window');
      after = await updateIssue(issue.id, { dueDate: null }, USER);
      assert.equal(after.targetDate, '2026-11', 'clearing the due date leaves the target');

      // Next actions: an unstarted issue with a future target is parked.
      const na = await projects.createProject({ name: `NA ${tag}`, status: 'started' }, USER);
      projectIds.push(na.id);
      const find = async () => (await projects.listNextActions(USER)).find((x) => x.id === na.id);
      for (const n of [1, 2, 3]) {
        await createIssue(
          {
            ...inTeam,
            title: `later ${n}`,
            projectId: na.id,
            state: 'Todo',
            priority: 1,
            targetDate: '2099',
          },
          USER,
        );
      }
      let row = await find();
      assert.equal(row?.nextAction, null);
      assert.equal(row?.eligible, 0);
      assert.equal(row?.parked, 3);
      const past = await createIssue(
        {
          ...inTeam,
          title: 'past target',
          projectId: na.id,
          state: 'Todo',
          targetDate: '2020-Q1',
        },
        USER,
      );
      const startedLater = await createIssue(
        {
          ...inTeam,
          title: 'started, future target',
          projectId: na.id,
          state: 'In Progress',
          targetDate: '2099',
        },
        USER,
      );
      row = await find();
      assert.equal(row?.eligible, 2);
      assert.equal(row?.parked, 3);
      assert.equal(row?.nextAction?.id, startedLater.id, 'a started issue is never parked');
      await updateIssue(startedLater.id, { state: 'Done' }, USER);
      assert.equal((await find())?.nextAction?.id, past.id);
    } finally {
      await db.delete(schema.initiatives).where(inArray(schema.initiatives.id, initiativeIds));
      await db.delete(schema.issues).where(eq(schema.issues.teamId, team.id));
      await db.delete(schema.projects).where(inArray(schema.projects.id, projectIds));
      await db.delete(schema.teams).where(eq(schema.teams.id, team.id));
      await pool.end();
    }
  },
);
