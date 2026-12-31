import assert from 'node:assert/strict';
import { test } from 'node:test';
import { USER } from '../test-actors';

// Opt-in, like project-activity.db.test.ts: TEST_DATABASE_URL must name a test/scratch database.
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && /test|scratch/i.test(new URL(url).pathname);

test(
  'initiatives: fields, labels, project links, progress and deletes',
  { skip: !safe && 'set TEST_DATABASE_URL to a test/scratch database' },
  async () => {
    process.env.DATABASE_URL = url; // read when `db` is first imported, below
    const { runMigrations } = await import('../db/migrate');
    const { db, schema, pool } = await import('../db');
    const { inArray } = await import('drizzle-orm');
    const init = await import('./initiatives');
    const { createIssue, updateIssue, deleteIssue } = await import('./issues');
    const { createProject, deleteProject, purgeProject } = await import('./projects');
    const { createTeam, ensureDefaultTeam } = await import('./teams');

    await runMigrations();
    await ensureDefaultTeam(USER);
    // Unique keys so the test can run again on the same database.
    const tag = Math.random()
      .toString(36)
      .replace(/[^a-z]/g, '')
      .slice(0, 3)
      .toUpperCase();
    const parentTeam = await createTeam({ key: `P${tag}`, name: 'Parent' }, USER);
    const subTeam = await createTeam(
      { key: `S${tag}`, name: 'Sub', parentId: parentTeam.id },
      USER,
    );
    const otherTeam = await createTeam({ key: `O${tag}`, name: 'Other' }, USER);
    const teamIds = [parentTeam.id, subTeam.id, otherTeam.id];
    const inTeam = { teamId: parentTeam.id };

    const p1 = await createProject({ name: `One ${tag}` }, USER);
    const p2 = await createProject({ name: `Two ${tag}` }, USER);
    const ids: string[] = [];
    try {
      // Defaults.
      const minimal = await init.createInitiative({ name: 'Minimal' }, USER);
      ids.push(minimal.id);
      assert.equal(minimal.status, 'planned');
      assert.equal(minimal.priority, 0);
      assert.equal(minimal.description, null);
      assert.equal(minimal.targetDate, null);
      assert.equal(minimal.teamId, null);
      assert.deepEqual(minimal.labels, []);
      assert.deepEqual(minimal.projects, []);
      assert.deepEqual(minimal.progress, { total: 0, completed: 0, percent: 0 });

      // Full create, with labels matched case-insensitively and deduplicated.
      const full = await init.createInitiative(
        {
          name: 'Full',
          description: '# Goal',
          status: 'proposed',
          priority: 2,
          targetDate: '2099-06-30',
          teamKey: parentTeam.key.toLowerCase(),
          labels: [`health${tag}`, `Q4${tag}`, `q4${tag}`],
          projectIds: [p1.id, p2.id, p1.id],
        },
        USER,
      );
      ids.push(full.id);
      assert.equal(full.status, 'proposed');
      assert.equal(full.priority, 2);
      assert.equal(full.targetDate, '2099-06-30');
      assert.equal(full.teamId, parentTeam.id);
      assert.equal(full.labels.length, 2);
      assert.deepEqual(full.projects.map((p) => p.id).toSorted(), [p1.id, p2.id].toSorted());

      // Unknown team or project: not found, nothing created.
      const before = (await init.listInitiatives({}, USER)).length;
      await assert.rejects(
        () => init.createInitiative({ name: 'x', teamKey: 'NOPE9' }, USER),
        /not found/,
      );
      await assert.rejects(
        () => init.createInitiative({ name: 'x', projectIds: [crypto.randomUUID()] }, USER),
        /not found/,
      );
      await assert.rejects(
        () => init.createInitiative({ name: 'x', teamId: crypto.randomUUID() }, USER),
        /not found/,
      );
      assert.equal((await init.listInitiatives({}, USER)).length, before);
      await assert.rejects(() => init.getInitiative(crypto.randomUUID(), USER), /not found/);

      // Team filter includes sub-teams, not unrelated teams.
      const sub = await init.createInitiative({ name: 'Sub', teamId: subTeam.id }, USER);
      const other = await init.createInitiative({ name: 'Other', teamId: otherTeam.id }, USER);
      ids.push(sub.id, other.id);
      const forParent = (await init.listInitiatives(inTeam, USER)).map((i) => i.id);
      assert.deepEqual(forParent.toSorted(), [full.id, sub.id].toSorted());

      // Update: status alone, clearing the team, replacing labels.
      const proposed = await init.updateInitiative(minimal.id, { status: 'proposed' }, USER);
      assert.equal(proposed.status, 'proposed');
      assert.equal(proposed.name, 'Minimal');
      const unowned = await init.updateInitiative(full.id, { teamId: null }, USER);
      assert.equal(unowned.teamId, null);
      assert.equal(unowned.status, 'proposed');
      const relabeled = await init.updateInitiative(
        full.id,
        {
          labels: [`q4${tag}`, `travel${tag}`],
        },
        USER,
      );
      assert.deepEqual(
        relabeled.labels.map((l) => l.name.toLowerCase()).toSorted(),
        [`q4${tag}`, `travel${tag}`].map((n) => n.toLowerCase()).toSorted(),
      );
      await assert.rejects(
        () => init.updateInitiative(crypto.randomUUID(), { name: 'x' }, USER),
        /not found/,
      );

      // Labels: reused across case, separate from issue labels.
      await createIssue({ title: 'labeled issue', labels: [`solo${tag}`] }, USER);
      const reused = await init.updateInitiative(
        sub.id,
        {
          labels: [`TRAVEL${tag}`, `solo${tag}`],
        },
        USER,
      );
      const travel = relabeled.labels.find(
        (l) => l.name.toLowerCase() === `travel${tag}`.toLowerCase(),
      );
      assert.ok(reused.labels.some((l) => l.id === travel!.id));
      const all = await init.listInitiativeLabels(USER);
      assert.equal(
        all.filter((l) => l.name.toLowerCase() === `travel${tag}`.toLowerCase()).length,
        1,
      );
      assert.ok(
        all.some((l) => l.name === `solo${tag}`),
        'a new initiative label, not the issue one',
      );
      const [issueLabel] = await db
        .select()
        .from(schema.labels)
        .where(inArray(schema.labels.name, [`solo${tag}`]));
      assert.ok(!all.some((l) => l.id === issueLabel!.id));

      // Links: a project in two initiatives, add twice, remove, unknown project.
      await init.addProjectToInitiative({ initiativeId: other.id, projectId: p1.id }, USER);
      const twice = await init.addProjectToInitiative(
        { initiativeId: other.id, projectId: p1.id },
        USER,
      );
      assert.equal(twice.projects.length, 1);
      const ofP1 = (await init.listInitiatives({ projectId: p1.id }, USER)).map((i) => i.id);
      assert.deepEqual(ofP1.toSorted(), [full.id, other.id].toSorted());
      const removed = await init.removeProjectFromInitiative(
        {
          initiativeId: other.id,
          projectId: p1.id,
        },
        USER,
      );
      assert.equal(removed.projects.length, 0);
      await init.removeProjectFromInitiative({ initiativeId: other.id, projectId: p1.id }, USER);
      await assert.rejects(
        () =>
          init.addProjectToInitiative(
            { initiativeId: other.id, projectId: crypto.randomUUID() },
            USER,
          ),
        /not found/,
      );

      // Progress: p1 has 3 issues (1 done); p2 has 1 done + 1 canceled → 2 of 4 = 50%.
      const done = (title: string, projectId: string) =>
        createIssue({ title, projectId, state: 'Done' }, USER);
      const d1 = await done('p1 done', p1.id);
      await createIssue({ title: 'p1 open a', projectId: p1.id }, USER);
      await createIssue({ title: 'p1 open b', projectId: p1.id }, USER);
      await done('p2 done', p2.id);
      const c = await createIssue({ title: 'p2 canceled', projectId: p2.id }, USER);
      await updateIssue(c.id, { state: 'Canceled' }, USER);
      const withProgress = await init.getInitiative(full.id, USER);
      assert.deepEqual(withProgress.progress, { total: 4, completed: 2, percent: 50 });
      const row = (await init.listInitiatives({}, USER)).find((i) => i.id === full.id);
      assert.equal(row?.progress.percent, 50);
      assert.equal(row?.projectCount, 2);
      const p1Row = withProgress.projects.find((p) => p.id === p1.id);
      assert.equal(p1Row?.progress.percent, 33);

      // A trashed issue doesn't count: 1 done of 3.
      await deleteIssue(d1.id, USER);
      assert.deepEqual((await init.getInitiative(full.id, USER)).progress, {
        total: 3,
        completed: 1,
        percent: 33,
      });

      // A trashed project drops out of its initiatives; deleting an initiative keeps its projects.
      await deleteProject(p2.id, USER);
      assert.deepEqual(
        (await init.getInitiative(full.id, USER)).projects.map((p) => p.id),
        [p1.id],
      );
      await init.deleteInitiative(full.id, USER);
      await assert.rejects(() => init.getInitiative(full.id, USER), /not found/);
      assert.ok(
        (
          await db
            .select()
            .from(schema.projects)
            .where(inArray(schema.projects.id, [p1.id]))
        ).length,
      );
      await assert.rejects(() => init.deleteInitiative(full.id, USER), /not found/);
    } finally {
      await db.delete(schema.initiatives).where(inArray(schema.initiatives.id, ids));
      for (const p of [p1, p2]) {
        await deleteProject(p.id, USER).catch(() => {});
        await purgeProject(p.id, USER).catch(() => {});
      }
      await db.delete(schema.teams).where(inArray(schema.teams.id, teamIds));
      await pool.end();
    }
  },
);
