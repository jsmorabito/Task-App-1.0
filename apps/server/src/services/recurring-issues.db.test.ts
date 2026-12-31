import assert from 'node:assert/strict';
import { test } from 'node:test';
import { USER } from '../test-actors';

// Runs against a real Postgres, so it is opt-in: point TEST_DATABASE_URL at a scratch database
// (never the real one — the name must say so), e.g.
//   docker exec taskapp-db psql -U postgres -c 'create database taskapp_test'
//   TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5434/taskapp_test pnpm test
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && /test|scratch/i.test(new URL(url).pathname);

function addDays(iso: string, days: number) {
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(y!, m! - 1, d! + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;
}

// A date far enough in the future that `createRecurringIssue`'s own opportunistic
// `runDueRecurringIssuesEverywhere()` call never touches it, so tests that care about *scheduling*
// (not spawning) can create a template without an immediate spawn racing their assertions.
const FAR_FUTURE = '2099-01-01';

test(
  'recurring issues: create, schedule, spawn, pause/resume, delete',
  { skip: !safe && 'set TEST_DATABASE_URL to a test/scratch database' },
  async () => {
    process.env.DATABASE_URL = url; // read when `db` is first imported, below
    const { runMigrations } = await import('../db/migrate');
    const { db, schema, pool } = await import('../db');
    const { eq, like } = await import('drizzle-orm');
    const { getIssue, listIssues } = await import('./issues');
    const { createProject, deleteProject, purgeProject } = await import('./projects');
    const { createMilestone } = await import('./milestones');
    const { ensureDefaultTeam, listTeams } = await import('./teams');
    const {
      createRecurringIssue,
      updateRecurringIssue,
      deleteRecurringIssue,
      listRecurringIssues,
      runDueRecurringIssuesEverywhere,
    } = await import('./recurring-issues');

    // Backdates a template's `nextRunAt` directly (bypassing the service layer, so it never
    // triggers `createRecurringIssue`'s own opportunistic spawn) to simulate "this template is
    // due" independently of when it was created.
    const backdate = (id: string, nextRunAt: string) =>
      db.update(schema.recurringIssues).set({ nextRunAt }).where(eq(schema.recurringIssues.id, id));

    await runMigrations();
    await ensureDefaultTeam(USER);
    const [team] = await listTeams(USER);

    const project = await createProject({ name: 'Recurring test' }, USER);
    const otherProject = await createProject({ name: 'Other project' }, USER);
    const milestone = await createMilestone({ projectId: project.id, name: 'M1' }, USER);
    // The service's own "today" (local calendar), not toISOString(): that is UTC, a day ahead in the
    // evening west of Greenwich, which made "due today" a future date and nothing spawned.
    const { todayISO } = await import('../lib/dates');
    const today = todayISO();
    // Every title carries a per-run suffix, so issues spawned by an earlier run of this test (or
    // one that failed before cleanup) can't match this run's searches, and `finally` can find
    // everything this run created.
    const run = Math.random().toString(36).slice(2, 10);
    const t = (title: string) => `${title} ${run}`;

    try {
      // Minimal creation. Future-dated so `createRecurringIssue`'s own eager spawn check never
      // touches it, and these assertions see exactly what was requested.
      const minimal = await createRecurringIssue(
        {
          teamId: team!.id,
          title: t('Water the plants'),
          firstDueDate: FAR_FUTURE,
          intervalCount: 1,
          intervalUnit: 'week',
        },
        USER,
      );
      assert.equal(minimal.active, true);
      assert.equal(minimal.nextRunAt, FAR_FUTURE);
      assert.equal(minimal.description, null);
      await deleteRecurringIssue(minimal.id, USER);

      // Mismatched project/milestone: rejected, nothing created.
      const countBefore = (await listRecurringIssues(USER)).length;
      await assert.rejects(
        () =>
          createRecurringIssue(
            {
              teamId: team!.id,
              title: t('Bad'),
              projectId: otherProject.id,
              milestoneId: milestone.id,
              firstDueDate: FAR_FUTURE,
              intervalCount: 1,
              intervalUnit: 'week',
            },
            USER,
          ),
        /not in project/,
      );
      assert.equal((await listRecurringIssues(USER)).length, countBefore);

      // Pause/resume doesn't backfill: nextRunAt jumps to today, not left in the past. Created
      // future-dated, then backdated directly so creation itself doesn't spawn anything.
      const stale = await createRecurringIssue(
        {
          teamId: team!.id,
          title: t('Stale schedule'),
          firstDueDate: FAR_FUTURE,
          intervalCount: 1,
          intervalUnit: 'day',
        },
        USER,
      );
      await backdate(stale.id, '2020-01-01');
      const paused = await updateRecurringIssue(stale.id, { active: false }, USER);
      assert.equal(paused.nextRunAt, '2020-01-01'); // pausing alone doesn't touch the schedule
      const resumed = await updateRecurringIssue(stale.id, { active: true }, USER);
      // Resuming jumps to today and (since it's now due and active) spawns immediately, advancing
      // past today by one more interval — either way, never left in the past.
      assert.ok(resumed.nextRunAt >= today, `expected ${resumed.nextRunAt} >= ${today}`);
      await deleteRecurringIssue(stale.id, USER);

      // Spawning: due, not due, long-overdue (catch up by exactly one interval), and inactive. All
      // created future-dated first — every create/update below performs its own opportunistic
      // `runDueRecurringIssuesEverywhere()` sweep of the *whole* table, so backdating one row before another
      // template is created would let that other create's sweep process it early. Backdating only
      // after every create/update is done means only the explicit `runDueRecurringIssuesEverywhere()` call
      // below triggers the spawns under test.
      const due = await createRecurringIssue(
        {
          teamId: team!.id,
          title: t('Due template'),
          description: 'stamped body',
          priority: 2,
          projectId: project.id,
          milestoneId: milestone.id,
          labels: ['chore'],
          firstDueDate: FAR_FUTURE,
          intervalCount: 2,
          intervalUnit: 'day',
        },
        USER,
      );
      const notYetDue = await createRecurringIssue(
        {
          teamId: team!.id,
          title: t('Future template'),
          firstDueDate: '2099-06-01',
          intervalCount: 1,
          intervalUnit: 'week',
        },
        USER,
      );
      const longOverdue = await createRecurringIssue(
        {
          teamId: team!.id,
          // Avoid "...due template" as a substring (would collide with listIssues's search below).
          title: t('Ancient chore template'),
          firstDueDate: FAR_FUTURE,
          intervalCount: 3,
          intervalUnit: 'day',
        },
        USER,
      );
      const inactive = await createRecurringIssue(
        {
          teamId: team!.id,
          title: t('Inactive template'),
          firstDueDate: FAR_FUTURE,
          intervalCount: 1,
          intervalUnit: 'day',
        },
        USER,
      );
      await updateRecurringIssue(inactive.id, { active: false }, USER);

      await backdate(due.id, today);
      await backdate(longOverdue.id, '2020-01-01');
      await backdate(inactive.id, '2020-01-01');

      await runDueRecurringIssuesEverywhere();

      const templates = await listRecurringIssues(USER);
      const afterDue = templates.find((r) => r.id === due.id)!;
      assert.equal(afterDue.nextRunAt, addDays(today, 2));

      const spawned = await listIssues({ query: t('Due template') }, USER);
      assert.equal(spawned.length, 1);
      assert.equal(spawned[0]!.description, 'stamped body');
      assert.equal(spawned[0]!.priority, 2);
      assert.equal(spawned[0]!.project?.id, project.id);
      assert.equal(spawned[0]!.milestone?.id, milestone.id);
      assert.equal(spawned[0]!.dueDate, today);
      assert.deepEqual(
        spawned[0]!.labels.map((l) => l.name),
        ['chore'],
      );
      const spawnedDetail = await getIssue(spawned[0]!.identifier, USER);
      assert.equal(spawnedDetail.history[0]?.source, 'recurring');

      const afterNotYetDue = templates.find((r) => r.id === notYetDue.id)!;
      assert.equal(afterNotYetDue.nextRunAt, '2099-06-01');

      const afterLongOverdue = templates.find((r) => r.id === longOverdue.id)!;
      // Exactly one interval past the original nextRunAt, not caught up to today.
      assert.equal(afterLongOverdue.nextRunAt, addDays('2020-01-01', 3));

      const afterInactive = templates.find((r) => r.id === inactive.id)!;
      assert.equal(afterInactive.nextRunAt, '2020-01-01'); // untouched: still inactive

      // Delete: template gone, its spawned issue stays.
      await deleteRecurringIssue(due.id, USER);
      assert.equal(
        (await listRecurringIssues(USER)).some((r) => r.id === due.id),
        false,
      );
      const stillThere = await getIssue(spawned[0]!.identifier, USER);
      assert.equal(stillThere.title, t('Due template'));
    } finally {
      // Issues spawned from the templates (they outlive their template), then the templates.
      await db.delete(schema.issues).where(like(schema.issues.title, `% ${run}`));
      await db.delete(schema.recurringIssues).where(like(schema.recurringIssues.title, `% ${run}`));
      for (const p of [project, otherProject]) {
        await deleteProject(p.id, USER);
        await purgeProject(p.id, USER);
      }
    }
    await pool.end();
  },
);
