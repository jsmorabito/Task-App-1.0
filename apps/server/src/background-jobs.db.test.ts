import assert from 'node:assert/strict';
import { test } from 'node:test';

// Opt-in, like the other *.db.test.ts files: TEST_DATABASE_URL must name a test/scratch database.
//
// The jobs nobody asks for (recurring issues, emptying the trash, triage rules) with two workspaces
// that use the same names: each works in every workspace, and never across two.
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && /test|scratch/i.test(new URL(url).pathname);

test(
  'background jobs: every workspace is covered, each on its own',
  { skip: !safe && 'set TEST_DATABASE_URL to a test/scratch database' },
  async (t) => {
    process.env.DATABASE_URL = url; // read when `db` is first imported, below
    const { runMigrations } = await import('./db/migrate');
    const { db, pool, schema } = await import('./db');
    const { eq, inArray } = await import('drizzle-orm');
    const { todayISO } = await import('./lib/dates');
    const { createAgent } = await import('./services/assignees');
    const issues = await import('./services/issues');
    const { createLabel, listTeamLabels } = await import('./services/labels');
    const projects = await import('./services/projects');
    const recurring = await import('./services/recurring-issues');
    const { createTeam } = await import('./services/teams');
    const { enableTriage, enableWorkspaceTriage } = await import('./services/triage');
    const { createRule } = await import('./services/triage-rules');

    await runMigrations();
    const stamp = Date.now().toString(36);
    const workspace = async (name: string) => {
      const [ws] = await db
        .insert(schema.workspaces)
        .values({ slug: `${name}-${stamp}`, name })
        .returning();
      const actor = { workspaceId: ws!.id, source: 'user', userId: null };
      const team = await createTeam({ key: 'JOB', name: 'Jobs' }, actor);
      await createLabel({ teamId: team.id, name: 'Bug' }, actor);
      const agent = await createAgent('Worker', actor);
      const project = await projects.createProject({ name: 'Project' }, actor);
      return { name, actor, team, agent, project };
    };
    const both = [await workspace('one'), await workspace('two')];
    /** Checks that everything an issue points at belongs to its workspace. */
    const assertAtHome = async (id: string, w: (typeof both)[number]) => {
      const issue = await issues.getIssue(id, w.actor);
      const [row] = await db.select().from(schema.issues).where(eq(schema.issues.id, id));
      assert.equal(row!.workspaceId, w.actor.workspaceId);
      assert.equal(issue.team.id, w.team.id);
      assert.equal(issue.assignee?.id, w.agent.id, 'the agent of that name in its workspace');
      assert.equal(issue.project?.id, w.project.id);
      const own = (await listTeamLabels(w.team.id, w.actor)).map((l) => l.id);
      const used = await db
        .select({ id: schema.issueLabels.labelId })
        .from(schema.issueLabels)
        .where(eq(schema.issueLabels.issueId, id));
      assert.equal(used.length, 1);
      assert.ok(own.includes(used[0]!.id), 'the label of that name in its workspace');
    };

    await t.test('recurring issues spawn in their own workspace', async () => {
      const templates = [];
      for (const w of both) {
        const { id } = await recurring.createRecurringIssue(
          {
            teamId: w.team.id,
            title: `Weekly ${w.name}`,
            assignee: w.agent.id,
            projectId: w.project.id,
            labels: ['Bug'],
            firstDueDate: '2099-01-01',
            intervalCount: 1,
            intervalUnit: 'week',
          },
          w.actor,
        );
        templates.push(id);
      }
      await db
        .update(schema.recurringIssues)
        .set({ nextRunAt: todayISO() })
        .where(inArray(schema.recurringIssues.id, templates));
      await recurring.runDueRecurringIssuesEverywhere();
      for (const w of both) {
        const spawned = await issues.listIssues({ query: 'Weekly' }, w.actor);
        assert.deepEqual(
          spawned.map((i) => i.title),
          [`Weekly ${w.name}`],
        );
        await assertAtHome(spawned[0]!.id, w);
      }
    });

    await t.test('the trash is emptied in every workspace, by age alone', async () => {
      const old = new Date(Date.now() - (issues.TRASH_RETENTION_DAYS + 1) * 86_400_000);
      const made = [];
      for (const w of both) {
        const issue = async (title: string) => {
          const { id } = await issues.createIssue({ teamId: w.team.id, title }, w.actor);
          await issues.deleteIssue(id, w.actor);
          return id;
        };
        const project = async (name: string) => {
          const { id } = await projects.createProject({ name }, w.actor);
          await projects.deleteProject(id, w.actor);
          return id;
        };
        made.push({
          w,
          oldIssue: await issue('Old'),
          newIssue: await issue('New'),
          oldProject: await project('Old'),
          newProject: await project('New'),
        });
      }
      const oldIssues = made.map((m) => m.oldIssue);
      const oldProjects = made.map((m) => m.oldProject);
      await db
        .update(schema.issues)
        .set({ deletedAt: old })
        .where(inArray(schema.issues.id, oldIssues));
      await db
        .update(schema.projects)
        .set({ deletedAt: old })
        .where(inArray(schema.projects.id, oldProjects));
      await issues.purgeDeletedIssuesEverywhere();
      await projects.purgeDeletedProjectsEverywhere();
      for (const m of made) {
        const left = (await issues.listDeletedIssues(m.w.actor)).map((i) => i.id);
        assert.deepEqual(left, [m.newIssue], `${m.w.name}: its recent issue only`);
        const kept = (await projects.listDeletedProjects(m.w.actor)).map((p) => p.id);
        assert.deepEqual(kept, [m.newProject], `${m.w.name}: its recent project only`);
      }
    });

    await t.test('triage rules act on their own workspace’s issues', async () => {
      for (const w of both) {
        await enableWorkspaceTriage({ key: 'JIN' }, w.actor);
        await enableTriage(w.team.id, w.actor);
        await createRule(
          {
            name: 'Route',
            conditions: [{ field: 'text', in: 'title', anyOf: ['invoice'] }],
            actions: [{ type: 'route', teamId: w.team.id }],
          },
          w.actor,
        );
        await createRule(
          {
            teamId: w.team.id,
            name: 'Sort',
            conditions: [],
            actions: [
              { type: 'addLabels', names: ['Bug'] },
              { type: 'assignee', assigneeId: w.agent.id },
              { type: 'project', projectId: w.project.id },
              // Differs per workspace, so a rule of the other one would show.
              { type: 'priority', value: w.name === 'one' ? 1 : 4 },
            ],
          },
          w.actor,
        );
      }
      for (const w of both) {
        const { id } = await issues.createIssue(
          { title: 'An invoice to pay' },
          { ...w.actor, source: 'webhook' },
        );
        await assertAtHome(id, w);
        assert.equal((await issues.getIssue(id, w.actor)).priority, w.name === 'one' ? 1 : 4);
      }
    });

    await pool.end();
  },
);
