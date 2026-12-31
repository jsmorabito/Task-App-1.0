import assert from 'node:assert/strict';
import { test } from 'node:test';
import { USER } from '../test-actors';

// Opt-in, like the other *.db.test.ts files: TEST_DATABASE_URL must name a test/scratch database.
// Signs in over the real routes and calls the real router, so what is tested is what is reachable.
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && /test|scratch/i.test(new URL(url).pathname);

test(
  'accounts: owner upgrade, invites, roles, resets and deactivation',
  { skip: !safe && 'set TEST_DATABASE_URL to a test/scratch database' },
  async (t) => {
    const { hashPassword } = await import('../auth-core');
    const OWNER_PASSWORD = 'the owner passphrase';
    const seeded = await hashPassword(OWNER_PASSWORD);
    // Read when env is first imported, below.
    process.env.DATABASE_URL = url;
    process.env.OWNER_PASSWORD_HASH = seeded;
    process.env.SESSION_SECRET = 'x'.repeat(48);
    process.env.API_TOKEN = 'machine-token';
    const { runMigrations } = await import('../db/migrate');
    const { db, schema } = await import('../db');
    const { eq, sql } = await import('drizzle-orm');
    const { Hono } = await import('hono');
    const { clearAttempts, requestAuth } = await import('../auth');
    const { authRoutes } = await import('../routes/auth');
    const { agentRoutes } = await import('../routes/agent');
    const { appRouter } = await import('../trpc');
    const { hashToken } = await import('./oauth-core');
    const { assignableId, resolveAssignee } = await import('./assignees');
    const { createIssue, deleteIssue, listIssues, updateIssue } = await import('./issues');
    const { ensureDefaultTeam } = await import('./teams');
    const users = await import('./users');
    const signIn = async (email: string, password: string) =>
      users.verifySignIn(await users.signInAccount(email), password);

    await runMigrations();
    await ensureDefaultTeam(USER);

    // The scratch database outlives a run: start from the owner alone, as the migration leaves it.
    await db.delete(schema.accountLinks);
    const old = db
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(eq(schema.users.isServerOwner, false));
    // What other tests' people wrote stays, as nobody's.
    for (const table of [
      schema.comments,
      schema.issueHistory,
      schema.projectComments,
      schema.projectUpdates,
      schema.issueImages,
    ]) {
      await db
        .update(table)
        .set({ userId: null })
        .where(sql`${table.userId} in (${old})`);
    }
    await db.delete(schema.assignees).where(sql`${schema.assignees.userId} in (${old})`);
    await db.delete(schema.users).where(eq(schema.users.isServerOwner, false));
    await db.update(schema.users).set({ email: null, passwordHash: null, seedHash: null });
    await db
      .update(schema.assignees)
      .set({ name: 'Me' })
      .where(eq(schema.assignees.kind, 'person'));
    await users.applyOwnerPassword(seeded);

    const app = new Hono().route('/', authRoutes).route('/', agentRoutes);
    app.get('/whoami', async (c) => c.json(await requestAuth(c)));
    let client = 0;

    /** A browser: its own cookie jar and address. */
    const browser = () => {
      const ip = `10.0.0.${++client}`;
      let cookie = '';
      const post = async (path: string, body: unknown) => {
        const res = await app.request(path, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-forwarded-for': ip, cookie },
          body: JSON.stringify(body),
        });
        const set = res.headers.get('set-cookie');
        if (set) cookie = set.split(';')[0]!;
        return { status: res.status, body: (await res.json()) as Record<string, unknown> };
      };
      const get = async (path: string) =>
        (await (await app.request(path, { headers: { cookie } })).json()) as Record<string, any>;
      return {
        post,
        session: () => get('/auth/session'),
        /** The tRPC API as this browser's session sees it. */
        api: async () =>
          appRouter.createCaller((await get('/whoami')) as import('../auth').RequestAuth),
      };
    };
    const forbidden = (p: Promise<unknown>) =>
      assert.rejects(p, (e: { code?: string }) => e.code === 'FORBIDDEN');

    const owner = browser();

    await t.test('an upgraded owner signs in with the password alone', async () => {
      const before = await owner.session();
      assert.equal(before.passwordOnly, true);
      assert.equal(before.authenticated, false);
      assert.equal((await owner.post('/auth/login', { password: 'wrong' })).status, 401);
      assert.equal((await owner.post('/auth/login', { password: OWNER_PASSWORD })).status, 200);
      assert.equal((await owner.session()).user.role, 'owner');
    });

    await t.test('the setting resets the password only when it changes', async () => {
      const changed = 'changed in the app';
      const other = browser();
      await other.post('/auth/login', { password: OWNER_PASSWORD });
      const wrong = await owner.post('/auth/password', { current: 'nope', password: changed });
      assert.equal(wrong.status, 400);
      const ok = await owner.post('/auth/password', { current: OWNER_PASSWORD, password: changed });
      assert.equal(ok.status, 200);
      assert.equal((await owner.session()).authenticated, true, 'this browser stays signed in');
      assert.equal((await other.session()).authenticated, false, 'the others do not');

      await users.applyOwnerPassword(seeded); // a restart with the same setting
      assert.ok(await signIn('', changed));
      assert.equal(await signIn('', OWNER_PASSWORD), null);

      await users.applyOwnerPassword(await hashPassword(OWNER_PASSWORD)); // a new value
      assert.ok(await signIn('', OWNER_PASSWORD));
      assert.equal((await owner.session()).authenticated, false);
      await owner.post('/auth/login', { password: OWNER_PASSWORD });
    });

    await t.test('inviting needs the owner to have an email, and names them after it', async () => {
      const invite = { email: 'sam@example.com', role: 'member' as const };
      await assert.rejects((await owner.api()).user.invite(invite), /email first/);
      await owner.post('/auth/email', { current: OWNER_PASSWORD, email: 'Ana@Example.com' });
      const first = await (await owner.api()).user.invite(invite);
      assert.equal(first.named, 'Ana');
      assert.equal((await owner.session()).user.name, 'Ana');
      assert.equal((await (await owner.api()).user.invite(invite)).named, null);
      await (await owner.api()).assignee.setMyName({ name: 'Ana' });
      assert.equal((await browser().session()).passwordOnly, false);
      assert.equal((await browser().post('/auth/login', { password: OWNER_PASSWORD })).status, 401);
      const again = await browser().post('/auth/login', {
        email: 'ana@example.com',
        password: OWNER_PASSWORD,
      });
      assert.equal(again.status, 200);
    });

    const sam = browser();
    const SAM = { email: 'sam@example.com', password: 'sam likes long passwords' };

    await t.test('an invite works once, and survives a taken name', async () => {
      const api = await owner.api();
      const first = await api.user.invite({ email: SAM.email, role: 'member' });
      const { token } = await api.user.invite({ email: 'SAM@example.com', role: 'member' });
      assert.equal((await api.user.invites()).length, 1, 'inviting again replaces the link');
      assert.equal((await sam.post('/auth/link', { token: first.token })).status, 404);
      const link = await sam.post('/auth/link', { token });
      assert.deepEqual(link.body, {
        kind: 'invite',
        email: SAM.email,
        workspace: 'Tasks',
        hasAccount: false,
        signedIn: null,
      });

      const join = (name: string, password = SAM.password) =>
        sam.post('/auth/join', { token, name, password });
      assert.equal((await join('ana')).status, 400, 'a name someone has');
      assert.equal((await join('me')).status, 400);
      assert.equal((await join('Sam', 'short')).status, 400);
      assert.equal((await sam.session()).authenticated, false);

      const both = await Promise.all([
        join('Sam'),
        browser().post('/auth/join', { token, name: 'Sam Two', password: SAM.password }),
      ]);
      assert.deepEqual(both.map((r) => r.status).sort(), [200, 404], 'one of two wins');
      if (both[0].status !== 200) {
        // The other browser won the race; carry on as that person.
        await sam.post('/auth/login', SAM);
        await (await sam.api()).assignee.setMyName({ name: 'Sam' });
      }
      const { user } = await sam.session();
      assert.equal(user.role, 'member');
      assert.equal(user.email, SAM.email);
      await assert.rejects(api.user.invite({ email: SAM.email, role: 'admin' }), /already/);
    });

    await t.test('revoked and expired links are refused', async () => {
      const api = await owner.api();
      const revoked = await api.user.invite({ email: 'x@example.com', role: 'member' });
      await api.user.revokeInvite({ id: (await api.user.invites())[0]!.id });
      const expired = await api.user.invite({ email: 'y@example.com', role: 'member' });
      await db
        .update(schema.accountLinks)
        .set({ expiresAt: new Date(Date.now() - 1000) })
        .where(eq(schema.accountLinks.tokenHash, hashToken(expired.token)));
      for (const { token } of [revoked, expired]) {
        const res = await browser().post('/auth/join', {
          token,
          name: 'Xavier',
          password: SAM.password,
        });
        assert.equal(res.status, 404);
      }
      assert.equal((await api.user.invites()).length, 0);
    });

    await t.test('an unknown email and a wrong password get the same answer', async () => {
      const unknown = await browser().post('/auth/login', { email: 'no@one.com', password: 'x' });
      const wrong = await browser().post('/auth/login', { email: SAM.email, password: 'x' });
      assert.equal(unknown.status, 401);
      assert.deepEqual(unknown, wrong);
    });

    await t.test('repeated failures are rate limited', async () => {
      const guesser = browser();
      for (let i = 0; i < 8; i++) await guesser.post('/auth/login', { ...SAM, password: 'x' });
      assert.equal((await guesser.post('/auth/login', SAM)).status, 429);
      assert.equal((await browser().post('/auth/login', SAM)).status, 200, 'others are not');
    });

    const ANA = { email: 'ana@example.com', password: OWNER_PASSWORD };

    await t.test('signing in to your own account gives no more guesses at another', async () => {
      const guesser = browser();
      for (let i = 0; i < 7; i++) await guesser.post('/auth/login', { ...ANA, password: 'x' });
      assert.equal((await guesser.post('/auth/login', SAM)).status, 200);
      assert.equal((await guesser.post('/auth/login', { ...ANA, password: 'x' })).status, 401);
      assert.equal((await guesser.post('/auth/login', { ...ANA, password: 'x' })).status, 429);
    });

    await t.test('guesses sent together are limited too', async () => {
      const guesser = browser();
      const wrong = await Promise.all(
        Array.from({ length: 20 }, () => guesser.post('/auth/login', { ...SAM, password: 'x' })),
      );
      assert.equal(wrong.filter((r) => r.status === 401).length, 8);
      assert.equal(wrong.filter((r) => r.status === 429).length, 12);

      const me = browser();
      await me.post('/auth/login', SAM);
      const input = { current: 'x', password: 'another long password' };
      const confirms = await Promise.all(
        Array.from({ length: 20 }, () => me.post('/auth/password', input)),
      );
      assert.equal(confirms.filter((r) => r.status === 400).length, 8);
      assert.equal(confirms.filter((r) => r.status === 429).length, 12);
    });

    await t.test('one account is limited across addresses, known or not', async () => {
      await browser().post('/auth/login', ANA); // forgets the guesses above
      for (const email of [ANA.email, 'nobody@example.com']) {
        const guess = () => browser().post('/auth/login', { email, password: 'x' });
        const before = await Promise.all(Array.from({ length: 40 }, guess));
        assert.ok(before.every((r) => r.status === 401));
        assert.equal((await guess()).status, 429, email);
      }
      assert.equal((await browser().post('/auth/login', SAM)).status, 200, 'others are not');
      clearAttempts(`account:${(await users.ownerUser(USER)).id}`);
    });

    await t.test('a member shares the work but not the admin or owner areas', async () => {
      const api = await sam.api();
      const ownerId = (await users.ownerUser(USER)).id;
      assert.ok((await api.team.list()).length > 0);
      const issue = await createIssue({ title: 'shared' }, USER);
      assert.equal((await api.issue.get({ ref: issue.identifier })).title, 'shared');

      await forbidden(api.user.list());
      await forbidden(api.user.invite({ email: 'z@example.com', role: 'admin' }));
      await forbidden(api.user.setRole({ id: ownerId, role: 'member' }));
      await forbidden(api.user.resetLink({ id: ownerId }));

      await deleteIssue(issue.identifier, USER);
      await forbidden(api.issue.purge({ ref: issue.id }));
      await forbidden(api.project.purge({ id: crypto.randomUUID() }));
      await forbidden(api.initiative.delete({ id: crypto.randomUUID() }));
      await api.issue.restore({ ref: issue.id });
      await deleteIssue(issue.identifier, USER);
      await (await owner.api()).issue.purge({ ref: issue.id });

      // The API token acts for the owner, so handing it to a member would undo every limit here.
      await forbidden(api.apiAccess.get());
      await forbidden(api.server.overview());
      // What is one's own needs no role (personal.db.test.ts has what is in it).
      assert.deepEqual(await api.agent.list(), []);
      assert.deepEqual((await api.oauth.connections()).connections, []);
      assert.match((await api.calendar.feed()).path, /token=/);
      assert.equal((await sam.post('/agent/chat', {})).status, 400, 'let in, but it said nothing');
    });

    await t.test('the API token opens no people or owner procedures', async () => {
      const token = appRouter.createCaller({
        auth: 'token',
        account: null,
        person: await users.ownerUser(USER),
      });
      assert.ok(await token.team.list());
      await assert.rejects(token.user.list(), /Sign in required/);
      await assert.rejects(token.apiAccess.get(), /Sign in required/);
      for (const personal of [
        token.inbox.list(),
        token.favorite.list(),
        token.checklist.list(),
        token.agent.list(),
        token.oauth.connections(),
        token.calendar.feed(),
        token.reminder.clear({ ref: 'TSK-1' }),
      ]) {
        await assert.rejects(personal, /Sign in required/);
      }
      await assert.rejects(token.issue.purge({ ref: crypto.randomUUID() }), /Sign in required/);
    });

    await t.test('an admin manages people, but never the owner', async () => {
      const samId = (await sam.session()).user.id as string;
      const ownerId = (await users.ownerUser(USER)).id;
      await (await owner.api()).user.setRole({ id: samId, role: 'admin' });
      const api = await sam.api();
      assert.equal((await api.user.list()).length, 2);
      await forbidden(api.user.setRole({ id: ownerId, role: 'member' }));
      await forbidden(api.user.deactivate({ id: ownerId }));
      await forbidden(api.user.resetLink({ id: ownerId }));
      await assert.rejects(api.user.deactivate({ id: samId }), /yourself/);
      await forbidden(api.apiAccess.get());

      // Losing the role takes back the invites that came with it.
      const { token } = await api.user.invite({ email: 'z@example.com', role: 'admin' });
      await (await owner.api()).user.setRole({ id: samId, role: 'member' });
      assert.equal((await browser().post('/auth/link', { token })).status, 404);
    });

    await t.test('a reset link sets a new password once and ends other sessions', async () => {
      const samId = (await sam.session()).user.id as string;
      const { token } = await (await owner.api()).user.resetLink({ id: samId });
      const other = browser();
      assert.equal(
        (await other.post('/auth/join', { token, name: 'Eve', password: SAM.password })).status,
        404,
        'a reset link is not an invite',
      );
      const password = 'a brand new password';
      assert.equal((await other.post('/auth/reset', { token, password })).status, 200);
      assert.equal((await other.session()).user.id, samId);
      assert.equal((await sam.session()).authenticated, false);
      assert.equal((await sam.post('/auth/login', SAM)).status, 401);
      assert.equal((await other.post('/auth/reset', { token, password })).status, 404);
      SAM.password = password;
      await sam.post('/auth/login', SAM);
    });

    await t.test('changing the password cancels an unused reset link', async () => {
      const samId = (await sam.session()).user.id as string;
      const { token } = await (await owner.api()).user.resetLink({ id: samId });
      // Another tab: the limiter test used up this account's own prompt.
      clearAttempts(`confirm:${samId}`);
      const password = 'changed to be safe';
      const res = await sam.post('/auth/password', { current: SAM.password, password });
      assert.equal(res.status, 200);
      SAM.password = password;
      assert.equal((await browser().post('/auth/link', { token })).status, 404);
      const taken = await browser().post('/auth/reset', { token, password: 'someone else chose' });
      assert.equal(taken.status, 404);
      assert.ok(await signIn(SAM.email, password));
    });

    await t.test('assigning by id survives a rename and never creates an agent', async () => {
      const api = await owner.api();
      const picked = (await api.assignee.list()).find((a) => a.name === 'Sam')!;
      await (await sam.api()).assignee.setMyName({ name: 'Samuel' });
      const issue = await api.issue.create({ title: 'picked before', assignee: picked.id });
      assert.equal(issue.assignee?.name, 'Samuel');
      await updateIssue(issue.id, { assignee: null }, USER);
      const again = await updateIssue(issue.id, { assignee: picked.id }, USER);
      assert.equal(again.assignee?.id, picked.id);

      const count = () => db.$count(schema.assignees);
      const before = await count();
      const gone = crypto.randomUUID();
      await assert.rejects(updateIssue(issue.id, { assignee: gone }, USER), /no longer exists/);
      assert.equal(await count(), before);
      await (await sam.api()).assignee.setMyName({ name: 'Sam' });
      await deleteIssue(issue.id, USER);
    });

    await t.test('deactivating ends access at once; the work and the name stay', async () => {
      const samId = (await sam.session()).user.id as string;
      const api = await owner.api();
      const issue = await createIssue({ title: 'for sam', assignee: 'sam' }, USER);
      assert.equal(issue.assignee?.kind, 'person');
      const { token } = await api.user.resetLink({ id: samId });

      await api.user.deactivate({ id: samId });
      assert.equal((await sam.session()).authenticated, false);
      assert.equal((await sam.post('/auth/login', SAM)).status, 401);
      assert.equal((await browser().post('/auth/link', { token })).status, 404);
      assert.equal((await api.issue.get({ ref: issue.id })).assignee?.name, 'Sam');
      assert.ok(!(await api.assignee.list()).some((a) => a.name === 'Sam'));
      await assert.rejects(resolveAssignee(db, 'Sam', USER), /no longer has access/);
      await assert.rejects(resolveAssignee(db, issue.assignee!.id, USER), /no longer has access/);
      assert.equal(await assignableId(db, issue.assignee!.id, USER), null);
      // Still findable, so someone can hand them over.
      const held = await listIssues({ assignee: 'sam', query: 'for sam' }, USER);
      assert.ok(held.some((i) => i.id === issue.id));

      await api.user.reactivate({ id: samId });
      assert.equal((await sam.session()).authenticated, false, 'old sessions stay ended');
      assert.equal((await sam.post('/auth/login', SAM)).status, 200);
      assert.equal(await assignableId(db, issue.assignee!.id, USER), issue.assignee!.id);
      await deleteIssue(issue.id, USER);
    });

    await t.test(
      'a new OWNER_PASSWORD_HASH lets in an owner who mistyped their email',
      async () => {
        const typo = { current: OWNER_PASSWORD, email: 'ana@exmaple.com' };
        const signedIn = browser();
        await signedIn.post('/auth/login', ANA);
        assert.equal((await signedIn.post('/auth/email', typo)).status, 200);
        assert.equal((await browser().post('/auth/login', ANA)).status, 401);

        const recovered = 'the recovered passphrase';
        await users.applyOwnerPassword(await hashPassword(recovered));
        // Sam has an account too, so an email is still asked for; Sam's sign-in is untouched.
        assert.equal((await browser().session()).passwordOnly, false);
        assert.equal((await browser().post('/auth/login', SAM)).status, 200);
        assert.equal((await browser().post('/auth/login', ANA)).status, 401, 'the old password');
        const sams = await browser().post('/auth/login', { ...SAM, password: recovered });
        assert.equal(sams.status, 401, "Sam's email never means the owner");

        const back = browser();
        const login = await back.post('/auth/login', { email: ANA.email, password: recovered });
        assert.equal(login.status, 200);
        assert.equal((await back.session()).user.role, 'owner');
        await back.post('/auth/email', { current: recovered, email: ANA.email });
        assert.equal(
          (await browser().post('/auth/login', { email: 'any@example.com', password: recovered }))
            .status,
          401,
          'once an email is set, only that one works',
        );
      },
    );
  },
);
