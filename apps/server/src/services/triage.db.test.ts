import assert from 'node:assert/strict';
import { test } from 'node:test';
import { USER, via } from '../test-actors';

// Runs against a real Postgres, so it is opt-in: point TEST_DATABASE_URL at a scratch database
// (never the real one — the name must say so). See recurring-issues.db.test.ts.
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && /test|scratch/i.test(new URL(url).pathname);

test(
  'triage: statuses, entry rule, exclusion, actions, snooze, workspace triage, queues',
  { skip: !safe && 'set TEST_DATABASE_URL to a test/scratch database' },
  async () => {
    process.env.DATABASE_URL = url; // read when `db` is first imported, below
    const { runMigrations } = await import('../db/migrate');
    const { db, schema, pool } = await import('../db');
    const { eq, inArray } = await import('drizzle-orm');
    const { addComment, createIssue, getIssue, listIssues, updateIssue, upsertFromExternal } =
      await import('./issues');
    const { createTeam, ensureDefaultTeam, listTeams, updateTeam } = await import('./teams');
    const { createState, deleteState, listStates } = await import('./workflow-states');
    const { addRelation } = await import('./relations');
    const { listCalendarEntries } = await import('./calendar');
    const triage = await import('./triage');

    await runMigrations();
    await ensureDefaultTeam(USER);
    const k = (p: string) => `${p}${Math.floor(Math.random() * 9000 + 1000)}`.slice(0, 5);
    const eng = await createTeam({ key: k('E'), name: 'Engineering' }, USER);
    const home = await createTeam({ key: k('H'), name: 'Home' }, USER);
    const teamIds = [eng.id, home.id];
    const types = async (teamId: string) => (await listStates(teamId, USER)).map((s) => s.type);
    // The intake team is a singleton that outlives the test; start from "off".
    await triage.disableWorkspaceTriage(USER).catch(() => {});

    try {
      // --- Statuses: triage is optional, first, and one per team.
      assert.ok(!(await types(eng.id)).includes('triage'));
      const triageState = await triage.enableTriage(eng.id, USER);
      assert.equal(
        (await triage.enableTriage(eng.id, USER)).id,
        triageState.id,
        'enabling twice: no-op',
      );
      assert.equal((await types(eng.id))[0], 'triage');
      await assert.rejects(
        createState({ teamId: eng.id, name: 'Inbound', type: 'triage' }, USER),
        /already has a triage status/,
      );

      // --- Entry rule.
      const fromMcp = await createIssue({ teamId: eng.id, title: 'from claude' }, via('mcp'));
      assert.equal(fromMcp.state.type, 'triage');
      const fromHook = await upsertFromExternal(
        { externalId: k('x'), teamKey: eng.key, title: 'from webhook' },
        via('generic'),
      );
      assert.equal((await getIssue(fromHook.identifier, USER)).state.type, 'triage');
      const own = await createIssue({ teamId: eng.id, title: 'mine' }, via('user'));
      assert.equal(own.state.type, 'backlog');
      const agentChat = await createIssue({ teamId: eng.id, title: 'asked' }, via('agent-chat'));
      assert.equal(agentChat.state.type, 'backlog');
      const fromView = await createIssue({ teamId: eng.id, title: 'in view', triage: true }, USER);
      assert.equal(fromView.state.type, 'triage');
      const explicit = await createIssue({ teamId: eng.id, title: 'x', state: 'Todo' }, via('mcp'));
      assert.equal(explicit.state.type, 'unstarted');
      const noTriage = await createIssue({ teamId: home.id, title: 'hook' }, via('generic'));
      assert.equal(noTriage.state.type, 'backlog');

      // --- Exclusion from normal views.
      const ids = (rows: { id: string }[]) => rows.map((r) => r.id);
      const listed = ids(await listIssues({ teamId: eng.id }, USER));
      assert.ok(!listed.includes(fromMcp.id) && listed.includes(own.id));
      const onlyTriage = await listIssues({ teamId: eng.id, stateType: 'triage' }, USER);
      assert.deepEqual(
        new Set(ids(onlyTriage)),
        new Set([fromMcp.id, fromView.id, (await getIssue(fromHook.identifier, USER)).id]),
      );
      assert.ok(
        ids(await listIssues({ teamId: eng.id, includeTriage: true }, USER)).includes(fromMcp.id),
      );
      const dated = await createIssue(
        { teamId: eng.id, title: 'dated', dueDate: '2099-02-03' },
        via('mcp'),
      );
      assert.ok(!(await listCalendarEntries(USER)).some((e) => e.id === dated.id));

      // --- Actions.
      const accepted = await triage.acceptIssue(
        fromMcp.identifier,
        { comment: 'Taking this' },
        via('user'),
      );
      assert.equal(accepted.state.type, 'backlog');
      const full = await getIssue(fromMcp.id, USER);
      assert.ok(full.comments.some((c) => c.body === 'Taking this'));
      assert.ok(full.history.some((h) => h.field === 'status' && h.source === 'user'));
      await assert.rejects(
        triage.acceptIssue(fromMcp.identifier, undefined, USER),
        /is not in triage/,
      );

      const declined = await triage.declineIssue(fromView.identifier, {}, via('mcp'));
      assert.equal(declined.state.type, 'canceled');

      const dup = await createIssue({ teamId: eng.id, title: 'dup' }, via('mcp'));
      await addRelation(
        { ref: dup.identifier, kind: 'duplicateOf', otherRef: own.identifier },
        via('user'),
      );
      assert.equal((await getIssue(dup.id, USER)).state.type, 'canceled');

      // --- Snooze: hidden until the time or newer activity; leaving triage clears it.
      const snoozy = await createIssue({ teamId: eng.id, title: 'later' }, via('mcp'));
      await assert.rejects(
        triage.snoozeIssue(snoozy.id, new Date(Date.now() - 1000), USER),
        /future/,
      );
      await triage.snoozeIssue(snoozy.id, new Date(Date.now() + 3_600_000), USER);
      const queue = async (o = {}) =>
        (await triage.listTriage({ teamKey: eng.key, ...o }, USER))[0]!.issues.map((i) => i.id);
      assert.ok(!(await queue()).includes(snoozy.id));
      assert.ok((await queue({ includeSnoozed: true })).includes(snoozy.id));
      await new Promise((r) => setTimeout(r, 20));
      await addComment(snoozy.id, 'any news?', via('mcp'));
      assert.ok((await queue()).includes(snoozy.id), 'a comment wakes it');
      // The time passing wakes it (no scheduler).
      await triage.snoozeIssue(snoozy.id, new Date(Date.now() + 3_600_000), USER);
      await db
        .update(schema.issues)
        .set({ triageSnoozedUntil: new Date(Date.now() - 1000) })
        .where(eq(schema.issues.id, snoozy.id));
      assert.ok((await queue()).includes(snoozy.id), 'the time passing wakes it');
      await triage.snoozeIssue(snoozy.id, new Date(Date.now() + 3_600_000), USER);
      await triage.acceptIssue(snoozy.id, undefined, USER);
      const [row] = await db.select().from(schema.issues).where(eq(schema.issues.id, snoozy.id));
      assert.equal(row!.triageSnoozedUntil, null);

      // --- Counts and the team's queue.
      const counts = await triage.triageCounts(USER);
      assert.equal(counts.byTeam[eng.id], (await queue()).length);
      assert.ok(counts.teamKeys.includes(eng.key) && !counts.teamKeys.includes(home.key));

      // --- Turning team triage off moves the waiting issues (with history).
      const waiting = await createIssue({ teamId: eng.id, title: 'waiting' }, via('mcp'));
      const todo = (await listStates(eng.id, USER)).find((s) => s.type === 'unstarted')!;
      await triage.disableTriage(eng.id, todo.id, USER);
      assert.ok(!(await types(eng.id)).includes('triage'));
      const moved = await getIssue(waiting.id, USER);
      assert.equal(moved.state.id, todo.id);
      assert.ok(moved.history.some((h) => h.field === 'status'));

      // --- Workspace triage.
      const before = await triage.getWorkspaceTriage(USER);
      const key = before.team?.key ?? k('IN');
      // A first-time key must be free (a reused intake team keeps its own).
      if (!before.team) {
        await assert.rejects(
          triage.enableWorkspaceTriage({ key: eng.key }, USER),
          /already in use/,
        );
      }
      const ws = await triage.enableWorkspaceTriage({ key }, USER);
      assert.ok(ws.enabled && ws.team!.kind === 'intake');
      const intakeKey = ws.team!.key;
      assert.ok(
        !(await listTeams(USER)).some((t) => t.kind === 'intake'),
        'hidden from team lists',
      );
      await assert.rejects(
        updateTeam({ id: ws.team!.id, parentId: eng.id }, USER),
        /can't be nested/,
      );
      await assert.rejects(
        updateTeam({ id: home.id, parentId: ws.team!.id }, USER),
        /can't be nested/,
      );
      await assert.rejects(
        createState({ teamId: ws.team!.id, name: 'Todo', type: 'unstarted' }, USER),
        /can't be changed/,
      );

      // Issues without a team are unrouted; moves into the intake team are refused.
      const unrouted = await createIssue({ title: 'who owns this?' }, via('generic'));
      assert.equal(unrouted.team.kind, 'intake');
      assert.equal(unrouted.state.type, 'triage');
      const unrouted2 = await createIssue({ title: 'second' }, via('mcp'));
      await assert.rejects(updateIssue(own.id, { teamKey: intakeKey }, USER), /workspace triage/);
      await assert.rejects(
        triage.acceptIssue(unrouted.identifier, undefined, USER),
        /Choose the team/,
      );

      // Route into a team's triage, or accept; the old identifier keeps resolving.
      await triage.enableTriage(eng.id, USER);
      const routed = await triage.routeIssue(unrouted.identifier, { teamKey: eng.key }, USER);
      assert.equal(routed.team.id, eng.id);
      assert.equal(routed.state.type, 'triage');
      assert.equal((await getIssue(unrouted.identifier, USER)).id, unrouted.id);
      const acceptedIn = await triage.acceptIssue(
        unrouted2.identifier,
        { teamKey: home.key },
        USER,
      );
      assert.equal(acceptedIn.team.id, home.id);
      assert.equal(acceptedIn.state.type, 'backlog');
      // Into a team with triage off: lands in its default status.
      const unrouted3 = await createIssue({ title: 'third' }, via('mcp'));
      assert.equal(
        (await triage.routeIssue(unrouted3.identifier, { teamKey: home.key }, USER)).state.type,
        'backlog',
      );

      // The roll-up: unrouted first, then the teams with triage on.
      const unrouted4 = await createIssue({ title: 'fourth' }, via('mcp'));
      const groups = await triage.listTriage({}, USER);
      assert.equal(groups[0]!.team.kind, 'intake');
      assert.deepEqual(
        groups[0]!.issues.map((i) => i.id),
        [unrouted4.id],
      );
      assert.ok(
        groups.some((g) => g.team.id === eng.id && g.issues.some((i) => i.id === routed.id)),
      );
      assert.ok(!groups.some((g) => g.team.id === home.id));

      // Off: refused while waiting; then on again keeps the key and numbering.
      await assert.rejects(triage.disableWorkspaceTriage(USER), /1 unrouted issue is waiting/);
      await triage.declineIssue(unrouted4.identifier, undefined, USER);
      assert.equal((await triage.disableWorkspaceTriage(USER)).enabled, false);
      const own2 = await createIssue({ title: 'no team, triage off' }, via('mcp'));
      assert.notEqual(own2.team.kind, 'intake');
      await db.delete(schema.issues).where(eq(schema.issues.id, own2.id));
      // An explicit intake key while off is refused, not filed canceled in a hidden team.
      await assert.rejects(
        createIssue({ title: 'explicit', teamKey: intakeKey }, via('mcp')),
        /Workspace triage is off/,
      );
      const again = await triage.enableWorkspaceTriage({}, USER);
      assert.equal(again.team!.key, intakeKey);
      const next = await createIssue({ title: 'fifth' }, via('mcp'));
      assert.equal(next.number, unrouted4.number + 1);
      // On: an explicit intake key from an own source still starts in its Triage.
      const intakeDirect = await createIssue(
        { title: 'explicit', teamKey: intakeKey },
        via('user'),
      );
      assert.equal(intakeDirect.state.type, 'triage');
      await triage.declineIssue(intakeDirect.identifier, undefined, USER);
      await triage.declineIssue(next.identifier, undefined, USER);

      // deleteState keeps its old guard for every other type.
      const backlog = (await listStates(home.id, USER)).find((s) => s.type === 'backlog')!;
      const todoHome = (await listStates(home.id, USER)).find((s) => s.type === 'unstarted')!;
      await assert.rejects(
        deleteState({ id: backlog.id, replacementId: todoHome.id }, USER),
        /at least one backlog/,
      );
    } finally {
      await triage.disableWorkspaceTriage(USER).catch(() => {});
      const intake = (await triage.getWorkspaceTriage(USER)).team;
      const scope = intake ? [...teamIds, intake.id] : teamIds;
      await db.delete(schema.issues).where(inArray(schema.issues.teamId, scope));
      await db.delete(schema.teams).where(inArray(schema.teams.id, teamIds));
      await pool.end();
    }
  },
);
