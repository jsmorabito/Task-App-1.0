import assert from 'node:assert/strict';
import { test } from 'node:test';
import { owner, USER, via } from '../test-actors';

// Runs against a real Postgres, so it is opt-in: point TEST_DATABASE_URL at a scratch database
// (never the real one — the name must say so). See recurring-issues.db.test.ts.
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && /test|scratch/i.test(new URL(url).pathname);

test(
  'triage suggestions: compute once, normalize, cache by version, fail and retry, filter, dismiss',
  { skip: !safe && 'set TEST_DATABASE_URL to a test/scratch database' },
  async () => {
    process.env.DATABASE_URL = url; // read when `db` is first imported, below
    const { runMigrations } = await import('../db/migrate');
    const { db, schema, pool } = await import('../db');
    const { eq, inArray } = await import('drizzle-orm');
    const { MockLanguageModelV4 } = await import('ai/test');
    const { createIssue, updateIssue } = await import('./issues');
    const { createTeam, ensureDefaultTeam } = await import('./teams');
    const triage = await import('./triage');
    const { addRelation } = await import('./relations');
    const { getSuggestions, dismissSuggestions } = await import('./triage-suggestions');

    await runMigrations();
    await ensureDefaultTeam(USER);
    const n = Math.floor(Math.random() * 9000 + 1000);
    const ten = await createTeam({ key: `TE${n}`.slice(0, 5), name: `Tenant ${n}` }, USER);
    const mus = await createTeam({ key: `MU${n}`.slice(0, 5), name: `Music ${n}` }, USER);
    const teamIds = [ten.id, mus.id];
    await triage.disableWorkspaceTriage(USER).catch(() => {});

    // A scripted model: each call answers with the next reply (JSON), and counts calls.
    let calls = 0;
    let reply: () => object = () => ({ team: null, labels: [], duplicates: [] });
    let fail = false;
    let lastPrompt = '';
    const model = new MockLanguageModelV4({
      doGenerate: async (options) => {
        calls++;
        lastPrompt = JSON.stringify(options.prompt);
        await new Promise((r) => setTimeout(r, 30));
        if (fail) throw new Error('model is down');
        return {
          content: [{ type: 'text', text: JSON.stringify(reply()) }],
          finishReason: { unified: 'stop', raw: undefined },
          usage: {
            inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
            outputTokens: { total: 5, text: 5, reasoning: 0 },
          },
          warnings: [],
        };
      },
    });
    const deps = { model, provider: 'openai-compatible' as const };

    try {
      // Labels the teams can use, and an open issue to be duplicated.
      const leakOld = await createIssue(
        { teamId: ten.id, title: `Leak under the bathroom sink ${n}`, labels: ['Repairs'] },
        via('user'),
      );
      await createIssue({ teamId: mus.id, title: 'Bridge idea', labels: ['Idea'] }, via('user'));

      // --- Not in triage: unavailable, no model call.
      const plain = await getSuggestions(leakOld.id, USER, {}, deps);
      assert.equal(plain.available, false);
      assert.equal(calls, 0);

      // --- Unrouted: a team, labels and a duplicate; invented names are dropped.
      const ws = await triage.enableWorkspaceTriage({ key: `I${n}`.slice(0, 5) }, USER);
      const leak = await createIssue(
        { title: `Ask landlord about the leak under the bathroom sink ${n}` },
        via('mcp'),
      );
      const oldId = `${ten.key}-${leakOld.number}`;
      reply = () => ({
        team: { key: ten.key.toLowerCase(), reason: 'Landlord matters' },
        labels: [
          { name: 'repairs', reason: 'A repair' },
          { name: 'Plumbing', reason: 'invented' },
          { name: 'Idea', reason: 'another team’s label' },
        ],
        duplicates: [
          { identifier: oldId, reason: 'Same leak' },
          { identifier: 'NOPE-1', reason: 'invented' },
        ],
      });
      // Two views at once: one model call.
      const [s1, s2] = await Promise.all([
        getSuggestions(leak.id, USER, {}, deps),
        getSuggestions(leak.id, USER, {}, deps),
      ]);
      assert.equal(calls, 1, 'concurrent requests share one call');
      // Every team gets its own examples, even next to a busier one.
      assert.match(lastPrompt, new RegExp(`${ten.key}: Tenant ${n}\\\\n  e\\.g\\. Leak under`));
      assert.match(lastPrompt, new RegExp(`${mus.key}: Music ${n}\\\\n  e\\.g\\. Bridge idea`));
      assert.deepEqual(s1, s2);
      assert.ok(s1.available && s1.status === 'ready');
      assert.equal(s1.team?.id, ten.id);
      assert.equal(s1.team?.reason, 'Landlord matters');
      assert.deepEqual(
        s1.labels.map((l) => l.name),
        ['Repairs'],
        'real spelling; invented and other teams’ labels dropped',
      );
      assert.deepEqual(
        s1.duplicates.map((d) => d.identifier),
        [oldId],
      );

      // --- Cached: no new call until the title/description/team changes.
      await getSuggestions(leak.id, USER, {}, deps);
      assert.equal(calls, 1);
      await updateIssue(leak.id, { priority: 2 }, via('user'));
      await getSuggestions(leak.id, USER, {}, deps);
      assert.equal(calls, 1, 'priority is not part of the version');
      await updateIssue(leak.id, { description: 'It drips at night' }, via('user'));
      await getSuggestions(leak.id, USER, {}, deps);
      assert.equal(calls, 2, 'an edit recomputes');

      // --- Filtered at read time: a routed issue loses its team suggestion; applied labels go.
      await triage.enableTriage(ten.id, USER);
      const routed = await triage.routeIssue(leak.id, { teamKey: ten.key }, USER);
      assert.equal(routed.state.type, 'triage');
      reply = () => ({
        team: null,
        labels: [{ name: 'Repairs', reason: 'A repair' }],
        duplicates: [{ identifier: oldId, reason: 'Same leak' }],
      });
      const afterRoute = await getSuggestions(leak.id, USER, {}, deps);
      assert.equal(calls, 3, 'a new team is a new version');
      assert.ok(afterRoute.available && afterRoute.status === 'ready');
      assert.equal(afterRoute.team, null);
      await updateIssue(leak.id, { labels: ['Repairs'] }, via('user'));
      const labeled = await getSuggestions(leak.id, USER, {}, deps);
      assert.ok(labeled.available && labeled.status === 'ready');
      assert.deepEqual(labeled.labels, [], 'an applied label disappears');
      assert.equal(calls, 3, 'labels are not part of the version');
      // A duplicate that is closed no longer shows.
      await updateIssue(leakOld.id, { state: 'Done' }, via('user'));
      const closed = await getSuggestions(leak.id, USER, {}, deps);
      assert.ok(closed.available && closed.status === 'ready');
      assert.deepEqual(closed.duplicates, []);

      // --- Dismiss: hidden until the next edit.
      await updateIssue(leakOld.id, { state: 'Todo' }, via('user'));
      await dismissSuggestions(leak.id, USER);
      const dismissed = await getSuggestions(leak.id, USER, {}, deps);
      assert.ok(dismissed.available && dismissed.status === 'ready');
      assert.equal(dismissed.duplicates.length, 0);
      await updateIssue(leak.id, { title: `Leak again ${n}` }, via('user'));
      const back = await getSuggestions(leak.id, USER, {}, deps);
      assert.ok(back.available && back.status === 'ready');
      assert.equal(back.duplicates.length, 1, 'a new version brings them back');

      // --- Failure: recorded, not retried until asked; a retry recomputes.
      const song = await createIssue({ title: `Song about leaks ${n}` }, via('mcp'));
      fail = true;
      const failed = await getSuggestions(song.id, await owner(), {}, deps);
      assert.ok(failed.available && failed.status === 'failed');
      assert.match(failed.error, /model is down/);
      const nobody = await getSuggestions(song.id, USER, {}, deps);
      assert.ok(nobody.available && nobody.status === 'failed');
      assert.equal(nobody.error, 'The model failed', 'its own words are for admins');
      const before = calls;
      await getSuggestions(song.id, USER, {}, deps);
      assert.equal(calls, before, 'a failure is cached too');
      fail = false;
      reply = () => ({ team: { key: mus.key, reason: 'A song' }, labels: [], duplicates: [] });
      const retried = await getSuggestions(song.id, USER, { refresh: true }, deps);
      assert.ok(retried.available && retried.status === 'ready');
      assert.equal(retried.team?.id, mus.id);

      // --- Leaving triage: no suggestions.
      await addRelation({ ref: song.id, kind: 'duplicateOf', otherRef: leak.id }, USER);
      assert.equal((await getSuggestions(song.id, USER, {}, deps)).available, false);

      await db.delete(schema.issues).where(eq(schema.issues.teamId, ws.team!.id));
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
