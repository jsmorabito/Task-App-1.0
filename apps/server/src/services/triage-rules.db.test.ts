import assert from 'node:assert/strict';
import { test } from 'node:test';
import { owner, USER, via } from '../test-actors';

// Runs against a real Postgres, so it is opt-in: point TEST_DATABASE_URL at a scratch database
// (never the real one — the name must say so). See recurring-issues.db.test.ts.
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && /test|scratch/i.test(new URL(url).pathname);

test(
  'triage rules: CRUD, entry hooks, merging, chaining, cycles, accept, history',
  { skip: !safe && 'set TEST_DATABASE_URL to a test/scratch database' },
  async () => {
    process.env.DATABASE_URL = url; // read when `db` is first imported, below
    const { runMigrations } = await import('../db/migrate');
    const { db, schema, pool } = await import('../db');
    const { and, eq, inArray } = await import('drizzle-orm');
    const { createIssue, getIssue, updateIssue } = await import('./issues');
    const { createTeam, ensureDefaultTeam } = await import('./teams');
    const { createProject } = await import('./projects');
    const { listInbox } = await import('./inbox');
    const triage = await import('./triage');
    const rules = await import('./triage-rules');

    await runMigrations();
    await ensureDefaultTeam(USER);
    const k = (p: string) => `${p}${Math.floor(Math.random() * 9000 + 1000)}`.slice(0, 5);
    const eng = await createTeam({ key: k('E'), name: 'Engineering' }, USER);
    const ops = await createTeam({ key: k('O'), name: 'Ops' }, USER);
    const music = await createTeam({ key: k('M'), name: 'Music' }, USER);
    const shop = await createTeam({ key: k('S'), name: 'Shopping' }, USER);
    const teamIds = [eng.id, ops.id, music.id, shop.id];
    const projectIds: string[] = [];
    await triage.disableWorkspaceTriage(USER).catch(() => {});
    const historyOf = (issueId: string) =>
      db.select().from(schema.issueHistory).where(eq(schema.issueHistory.issueId, issueId));
    const labelNames = async (ref: string) =>
      (await getIssue(ref, USER)).labels.map((l) => l.name).sort();

    try {
      // --- CRUD: only while the queue is on; validated; ordered.
      await assert.rejects(
        rules.createRule(
          {
            teamKey: eng.key,
            name: 'x',
            conditions: [],
            actions: [{ type: 'priority', value: 1 }],
          },
          USER,
        ),
        /Turn on triage/,
      );
      await triage.enableTriage(eng.id, USER);
      await triage.enableTriage(ops.id, USER);
      await triage.enableTriage(music.id, USER);
      await triage.enableTriage(shop.id, USER);
      await assert.rejects(
        rules.createRule({ teamKey: eng.key, name: 'x', conditions: [], actions: [] }, USER),
        /at least one action/,
      );
      await assert.rejects(
        rules.createRule(
          {
            teamKey: eng.key,
            name: 'self',
            conditions: [],
            actions: [{ type: 'route', teamKey: eng.key }],
          },
          USER,
        ),
        /own team/,
      );
      await assert.rejects(
        rules.createRule(
          {
            teamKey: eng.key,
            name: 'typo',
            conditions: [],
            actions: [{ type: 'assignee', assignee: 'Nobody By That Name' }],
          },
          USER,
        ),
        /No assignee/,
      );
      await assert.rejects(
        rules.createRule(
          {
            teamKey: eng.key,
            name: 'triage',
            conditions: [],
            actions: [{ type: 'accept', state: 'Triage' }],
          },
          USER,
        ),
        /outside triage/,
      );

      const bug = await rules.createRule(
        {
          teamKey: eng.key,
          name: 'Webhook bugs',
          conditions: [{ field: 'source', anyOf: ['generic'] }],
          actions: [{ type: 'addLabels', names: ['Bug'] }],
        },
        USER,
      );
      const crash = await rules.createRule(
        {
          teamKey: eng.key,
          name: 'Crashes are urgent',
          conditions: [{ field: 'text', in: 'either', anyOf: ['crash'] }],
          actions: [
            { type: 'priority', value: 1 },
            { type: 'addLabels', names: ['Crash'] },
          ],
        },
        USER,
      );
      const low = await rules.createRule(
        {
          teamKey: eng.key,
          name: 'Everything low',
          conditions: [],
          actions: [{ type: 'priority', value: 4 }],
        },
        USER,
      );
      assert.deepEqual(
        (await rules.listRules({ teamKey: eng.key }, USER)).rules.map((r) => r.id),
        [bug.id, crash.id, low.id],
      );

      // --- Created in triage: rules run before anyone sees it; labels add up; first wins.
      const hook = await createIssue(
        { teamKey: eng.key, title: 'App crash on start' },
        via('generic'),
      );
      const got = await getIssue(hook.id, USER);
      assert.equal(got.state.type, 'triage');
      assert.equal(got.priority, 1, 'the crash rule came first');
      assert.deepEqual(await labelNames(hook.id), ['Bug', 'Crash']);
      const lowRow = (await rules.listRules({ teamKey: eng.key }, USER)).rules.find(
        (r) => r.id === low.id,
      )!;
      assert.match(
        lowRow.lastConflict!.message,
        /Skipped priority Low: an earlier rule set Urgent/,
      );
      assert.equal(lowRow.lastConflict!.identifier, got.identifier);
      // Every rule change is the rule's, and stays out of the inbox.
      const rows = await historyOf(hook.id);
      assert.ok(rows.some((r) => r.field === 'priority' && r.source === 'triage-rule'));
      assert.ok(rows.some((r) => r.field === 'labels' && r.source === 'triage-rule'));
      const inbox = await listInbox(await owner());
      const entry = inbox.find((i) => i.issue.id === hook.id);
      assert.ok(entry, 'the webhook creation is still inbox news');
      assert.ok(
        !JSON.stringify(entry).includes('triage-rule'),
        'rule changes are not inbox events',
      );

      // --- Not on edits; again on re-entry.
      await rules.updateRule({ id: low.id, enabled: false }, USER);
      const quiet = await createIssue({ teamKey: eng.key, title: 'quiet' }, via('mcp'));
      assert.equal((await getIssue(quiet.id, USER)).priority, 0);
      await updateIssue(quiet.id, { title: 'now a crash' }, via('user'));
      assert.equal((await getIssue(quiet.id, USER)).priority, 0, 'a retitle runs no rule');
      await updateIssue(quiet.id, { state: 'Todo' }, via('user'));
      await updateIssue(quiet.id, { priority: 0 }, via('user'));
      await updateIssue(quiet.id, { state: 'Triage' }, via('user'));
      assert.equal((await getIssue(quiet.id, USER)).priority, 1, 'back into triage runs the rules');

      // --- Accept: leaves the queue for the default status (Shopping: Claude's buys).
      const project = await createProject(
        { name: `Groceries ${crypto.randomUUID().slice(0, 8)}` },
        USER,
      );
      projectIds.push(project.id);
      await rules.createRule(
        {
          teamKey: shop.key,
          name: 'Claude buys',
          conditions: [
            { field: 'source', anyOf: ['mcp'] },
            { field: 'text', in: 'title', anyOf: ['buy'] },
          ],
          actions: [{ type: 'accept' }, { type: 'project', project: project.name }],
        },
        USER,
      );
      const milk = await createIssue({ teamKey: shop.key, title: 'Buy milk' }, via('mcp'));
      const milkNow = await getIssue(milk.id, USER);
      assert.equal(milkNow.state.type, 'backlog');
      assert.equal(milkNow.project?.id, project.id);
      const flights = await createIssue({ teamKey: shop.key, title: 'Book flights' }, via('mcp'));
      assert.equal((await getIssue(flights.id, USER)).state.type, 'triage', 'all-of: no match');

      // --- Workspace rules route; the destination's rules run on arrival (chaining).
      const ws = await triage.enableWorkspaceTriage({ key: k('IN') }, USER);
      await rules.createRule(
        {
          name: 'Songs to Music',
          conditions: [{ field: 'text', in: 'title', anyOf: ['song', 'riff'] }],
          actions: [
            { type: 'route', teamKey: music.key },
            { type: 'addLabels', names: ['Lyrics'] },
          ],
        },
        USER,
      );
      await assert.rejects(
        rules.createRule({ name: 'bad', conditions: [], actions: [{ type: 'accept' }] }, USER),
        /only along with a route/,
      );
      await rules.createRule(
        {
          teamKey: music.key,
          name: 'Ideas',
          conditions: [],
          actions: [{ type: 'addLabels', names: ['Idea'] }],
        },
        USER,
      );
      const song = await createIssue({ title: 'Song idea: minor bridge' }, via('mcp'));
      const songNow = await getIssue(song.id, USER);
      assert.equal(songNow.team.id, music.id);
      assert.equal(songNow.state.type, 'triage');
      assert.deepEqual(await labelNames(song.id), ['Idea', 'Lyrics']);
      // A workspace rule's labels are the destination's, never the hidden intake team's.
      const intakeLabels = await db
        .select()
        .from(schema.labels)
        .where(eq(schema.labels.teamId, ws.team!.id));
      assert.deepEqual(intakeLabels, []);
      assert.ok(
        (await historyOf(song.id)).some((r) => r.field === 'team' && r.source === 'triage-rule'),
      );
      // Routed by hand into ENG's triage: ENG's rules run (source = who created it: mcp).
      const unrouted = await createIssue({ title: 'something crashed' }, via('generic'));
      assert.equal((await getIssue(unrouted.id, USER)).team.kind, 'intake');
      await triage.routeIssue(unrouted.id, { teamKey: eng.key }, USER);
      assert.deepEqual(await labelNames(unrouted.id), ['Bug', 'Crash']);

      // --- An earlier accept stands; a later rule's route is a conflict.
      const acceptFirst = await rules.createRule(
        {
          teamKey: shop.key,
          name: 'Accept receipts',
          conditions: [{ field: 'text', in: 'title', anyOf: ['receipt'] }],
          actions: [{ type: 'accept', state: 'Todo' }],
        },
        USER,
      );
      const routeLater = await rules.createRule(
        {
          teamKey: shop.key,
          name: 'Receipts to Ops',
          conditions: [{ field: 'text', in: 'title', anyOf: ['receipt'] }],
          actions: [{ type: 'route', teamKey: ops.key }],
        },
        USER,
      );
      const receipt = await createIssue(
        { teamKey: shop.key, title: 'Receipt: paint' },
        via('generic'),
      );
      const receiptNow = await getIssue(receipt.id, USER);
      assert.equal(receiptNow.team.id, shop.id);
      assert.equal(receiptNow.state.name, 'Todo');
      const [routeRow] = await db
        .select()
        .from(schema.triageRules)
        .where(eq(schema.triageRules.id, routeLater.id));
      assert.match(routeRow!.lastConflict!.message, /Skipped the route to Ops: an earlier rule/);
      await rules.updateRule({ id: acceptFirst.id, enabled: false }, USER);
      await rules.updateRule({ id: routeLater.id, enabled: false }, USER);
      // Project names match exactly: % and _ are not wildcards.
      await assert.rejects(
        rules.createRule(
          {
            teamKey: shop.key,
            name: 'wild',
            conditions: [],
            actions: [{ type: 'project', project: '%' }],
          },
          USER,
        ),
        /No project called %/,
      );

      // --- Cycles: ENG → OPS → ENG stops in OPS, with the second route as a conflict.
      await rules.createRule(
        {
          teamKey: eng.key,
          name: 'Deploys to Ops',
          conditions: [{ field: 'text', in: 'title', anyOf: ['deploy'] }],
          actions: [{ type: 'route', teamKey: ops.key }],
        },
        USER,
      );
      const back = await rules.createRule(
        {
          teamKey: ops.key,
          name: 'Back to Eng',
          conditions: [],
          actions: [{ type: 'route', teamKey: eng.key }],
        },
        USER,
      );
      // Reorder so the deploy route is ENG's first rule.
      const engRules = (await rules.listRules({ teamKey: eng.key }, USER)).rules.map((r) => r.id);
      await rules.reorderRules(
        {
          teamKey: eng.key,
          ids: [engRules.at(-1)!, ...engRules.slice(0, -1)],
        },
        USER,
      );
      const deploy = await createIssue({ teamKey: eng.key, title: 'Deploy failed' }, via('mcp'));
      const deployNow = await getIssue(deploy.id, USER);
      assert.equal(deployNow.team.id, ops.id);
      assert.equal(deployNow.state.type, 'triage');
      const [backRow] = await db
        .select()
        .from(schema.triageRules)
        .where(eq(schema.triageRules.id, back.id));
      assert.match(backRow!.lastConflict!.message, /a cycle/);

      // --- Rules are kept across off/on.
      const before = (await rules.listRules({ teamKey: music.key }, USER)).rules.map((r) => r.id);
      await triage.disableTriage(music.id, undefined, USER);
      await assert.rejects(rules.updateRule({ id: before[0]!, name: 'x' }, USER), /Turn on triage/);
      await triage.enableTriage(music.id, USER);
      assert.deepEqual(
        (await rules.listRules({ teamKey: music.key }, USER)).rules.map((r) => r.id),
        before,
      );

      // --- Delete (web only).
      await rules.deleteRule(before[0]!, USER);
      assert.equal((await rules.listRules({ teamKey: music.key }, USER)).rules.length, 0);

      // Off: the workspace's rules stay with the intake row.
      await db.delete(schema.issues).where(and(eq(schema.issues.teamId, ws.team!.id)));
    } finally {
      await triage.disableWorkspaceTriage(USER).catch(() => {});
      const intake = (await triage.getWorkspaceTriage(USER)).team;
      if (intake)
        await db.delete(schema.triageRules).where(eq(schema.triageRules.teamId, intake.id));
      const scope = intake ? [...teamIds, intake.id] : teamIds;
      await db.delete(schema.issues).where(inArray(schema.issues.teamId, scope));
      await db.delete(schema.teams).where(inArray(schema.teams.id, teamIds));
      if (projectIds.length)
        await db.delete(schema.projects).where(inArray(schema.projects.id, projectIds));
      await pool.end();
    }
  },
);
