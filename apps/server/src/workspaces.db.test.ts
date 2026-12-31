import assert from 'node:assert/strict';
import { test } from 'node:test';

// Needs a Postgres it may write to: TEST_DATABASE_URL=postgres://…/taskapp_test (never the real one).
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && /test|scratch/.test(new URL(url).pathname);

test(
  'workspaces: creating, inviting, removing, resets and the server owner',
  { skip: !safe && 'set TEST_DATABASE_URL to a test/scratch database' },
  async (t) => {
    process.env.DATABASE_URL = url; // read when `db` is first imported, below
    process.env.SESSION_SECRET = 'x'.repeat(48);
    process.env.API_TOKEN = 'machine-token';
    process.env.TRIAGE_SUGGESTIONS = 'on';
    const { hashPassword } = await import('./auth-core');
    const PASSWORD = 'one password for everybody';
    const seeded = await hashPassword(PASSWORD);
    process.env.OWNER_PASSWORD_HASH = seeded;
    const { runMigrations } = await import('./db/migrate');
    const { db, pool, schema } = await import('./db');
    const { eq, sql } = await import('drizzle-orm');
    const { MockLanguageModelV4 } = await import('ai/test');
    const { Hono } = await import('hono');
    const { requestAuth } = await import('./auth');
    const { authRoutes } = await import('./routes/auth');
    const { agentRoutes } = await import('./routes/agent');
    const { appRouter } = await import('./trpc');
    const { FIRST_WORKSPACE } = await import('./services/scope');
    const { createIssue } = await import('./services/issues');
    const { getSuggestions } = await import('./services/triage-suggestions');
    const { ensureDefaultTeam } = await import('./services/teams');
    const { applyOwnerPassword, serverOwner } = await import('./services/users');

    await runMigrations();
    await ensureDefaultTeam(FIRST_WORKSPACE);
    const stamp = Date.now().toString(36);
    const mail = (who: string) => `${who}-${stamp}@example.com`;
    await db
      .update(schema.users)
      .set({ seedHash: null })
      .where(eq(schema.users.isServerOwner, true));
    await applyOwnerPassword(seeded);
    const root = await serverOwner();
    await db
      .update(schema.users)
      .set({ email: mail('root') })
      .where(eq(schema.users.id, root.id));
    await db
      .update(schema.assignees)
      .set({ name: `Root ${stamp}` })
      .where(
        sql`${schema.assignees.userId} = ${root.id} and ${schema.assignees.workspaceId} = ${FIRST_WORKSPACE.workspaceId}`,
      );

    const app = new Hono().route('/', authRoutes).route('/', agentRoutes);
    app.get('/whoami', async (c) => c.json(await requestAuth(c)));
    let client = 0;
    /** A browser: its own cookie jar and address. `at`: the workspace its requests name. */
    const browser = () => {
      const ip = `10.1.0.${++client}`;
      let cookie = '';
      const named = (at?: string): Record<string, string> => (at ? { 'x-workspace': at } : {});
      const post = async (path: string, body: unknown, at?: string) => {
        const res = await app.request(path, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-forwarded-for': ip,
            cookie,
            ...named(at),
          },
          body: JSON.stringify(body),
        });
        const set = res.headers.get('set-cookie');
        if (set) cookie = set.split(';')[0]!;
        return { status: res.status, body: (await res.json()) as Record<string, any> };
      };
      const get = async (path: string, at?: string) =>
        (await (await app.request(path, { headers: { cookie, ...named(at) } })).json()) as Record<
          string,
          any
        >;
      return {
        post,
        signIn: (who: string, password = PASSWORD) =>
          post('/auth/login', { email: mail(who), password }),
        session: (at?: string) => get('/auth/session', at),
        api: async (at?: string) =>
          appRouter.createCaller(
            (await get('/whoami', at)) as unknown as import('./auth').RequestAuth,
          ),
      };
    };
    const code = (expected: string) => (e: { code?: string }) => e.code === expected;
    const slugs = async (b: ReturnType<typeof browser>) =>
      ((await b.session()).workspaces as { slug: string }[]).map((w) => w.slug);
    const acme = `acme-${stamp}`;

    const owner = browser();
    assert.equal((await owner.signIn('root')).status, 200);
    /** Invites someone new to the first workspace and joins as them. */
    const newcomer = async (who: string) => {
      const { token } = await (await owner.api()).user.invite({ email: mail(who), role: 'member' });
      const b = browser();
      const joined = await b.post('/auth/join', {
        token,
        name: `${who} ${stamp}`,
        password: PASSWORD,
      });
      assert.equal(joined.status, 200, JSON.stringify(joined.body));
      return { ...b, id: (await b.session()).user.id as string };
    };
    const sam = await newcomer('sam');
    const ana = await newcomer('ana');

    await t.test('nothing is filed in the first workspace by default', async () => {
      const failing = [
        sql`insert into teams (key, name) values ('NOWS', 'No workspace')`,
        sql`insert into projects (name) values ('No workspace')`,
        sql`insert into checklist_items (text) values ('No workspace')`,
      ];
      for (const query of failing) {
        await assert.rejects(db.execute(query), (e: { cause?: { code?: string } }) => {
          assert.equal(e.cause?.code, '23502'); // not null
          return true;
        });
      }
      const { rows } = await db.execute(sql`
        select table_name from information_schema.columns
         where table_schema = 'public' and column_name = 'workspace_id' and column_default is not null`);
      assert.deepEqual(rows, []);
    });

    await t.test('anyone with an account creates a workspace, and is alone in it', async () => {
      await (await sam.api()).assignee.setMyImage({ image: 'data:image/png;base64,AAAA' });
      const made = await (
        await sam.api()
      ).workspace.create({ name: ' Acme  Inc ', slug: acme, teamKey: 'acm' });
      assert.deepEqual(made, { slug: acme, name: 'Acme Inc' });
      const { user, workspaces } = await sam.session(acme);
      assert.equal(user.role, 'owner');
      assert.equal(user.name, `sam ${stamp}`);
      assert.deepEqual(
        workspaces.map((w: { slug: string; role: string }) => [w.slug, w.role]),
        [
          ['main', 'member'],
          [acme, 'owner'],
        ],
      );
      const api = await sam.api(acme);
      assert.deepEqual(
        (await api.team.list()).map((x) => [x.key, x.name]),
        [['ACM', 'Acme Inc']],
      );
      assert.equal((await api.issue.list({})).length, 0);
      const people = await api.assignee.list();
      assert.equal(people.length, 1);
      assert.equal(people[0]!.image, 'data:image/png;base64,AAAA');
      assert.equal((await api.issue.create({ title: 'First' })).identifier, 'ACM-1');

      // The server owner gets what anyone else outside gets.
      assert.equal((await owner.session(acme)).user, null);
      await assert.rejects((await owner.api(acme)).team.list(), code('NOT_FOUND'));
      assert.deepEqual(await owner.session(acme), await owner.session(`no-${stamp}`));
      const chat = await owner.post('/agent/chat', {}, acme);
      assert.equal(chat.status, 404);
    });

    await t.test('an address is used once, also by two at the same time', async () => {
      const api = await sam.api();
      const count = () => db.$count(schema.workspaces);
      const before = await count();
      const create = (slug: string, by = api) =>
        by.workspace.create({ name: 'Other', slug, teamKey: 'OTH' });
      await assert.rejects(create(acme), /is taken/);
      await assert.rejects(create('main'), /is taken/);
      for (const bad of ['', 'a', 'Acme', 'a b', '-a', 'a--b', 'a/b', 'é1', 'x'.repeat(41)]) {
        await assert.rejects(create(bad), /for the address/, bad);
      }
      // A refused team key leaves no workspace behind.
      const bad = { name: 'Other', slug: `bad-${stamp}`, teamKey: '1' };
      await assert.rejects(api.workspace.create(bad), /Team key/);
      assert.equal(await count(), before);

      const slug = `race-${stamp}`;
      const both = await Promise.allSettled([create(slug), create(slug, await ana.api())]);
      assert.deepEqual(both.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
      assert.equal(await count(), before + 1);
    });

    await t.test('the API token creates none, and only admins rename', async () => {
      const token = appRouter.createCaller({ auth: 'token', account: null, person: null });
      const input = { name: 'T', slug: `token-${stamp}`, teamKey: 'T' };
      await assert.rejects(token.workspace.create(input), code('UNAUTHORIZED'));
      await assert.rejects((await sam.api()).workspace.rename({ name: 'Mine' }), code('FORBIDDEN'));
      const renamed = await (await sam.api(acme)).workspace.rename({ name: 'Acme' });
      assert.equal(renamed.name, 'Acme');
      const mine = (await sam.session()).workspaces as { slug: string; name: string }[];
      assert.equal(mine.find((w) => w.slug === acme)!.name, 'Acme');
      assert.notEqual(mine.find((w) => w.slug === 'main')!.name, 'Acme');
    });

    await t.test('admins set the picture of their own workspace only', async () => {
      const image = 'data:image/png;base64,AAAA';
      const imageOf = async (slug: string) =>
        ((await sam.session()).workspaces as { slug: string; image: string | null }[]).find(
          (w) => w.slug === slug,
        )!.image;
      const before = await imageOf('main');
      await assert.rejects((await sam.api()).workspace.setImage({ image }), code('FORBIDDEN'));
      const { workspace } = await sam.api(acme);
      await workspace.setImage({ image });
      assert.equal(await imageOf(acme), image);
      assert.equal(await imageOf('main'), before);
      const svg = 'data:image/svg+xml;base64,AAAA';
      await assert.rejects(workspace.setImage({ image: svg }), code('BAD_REQUEST'));
      await workspace.setImage({ image: null });
      assert.equal(await imageOf(acme), null);
    });

    const invite = async (
      who: string,
      role: 'admin' | 'member' = 'member',
      at = acme,
      by: Pick<typeof sam, 'api'> = sam,
    ) => (await (await by.api(at)).user.invite({ email: mail(who), role })).token;

    await t.test('an account joins with its session, keeping one password', async () => {
      // The answer says nothing about accounts elsewhere.
      const known = await (await sam.api(acme)).user.invite({ email: mail('ana'), role: 'admin' });
      const unknown = await (
        await sam.api(acme)
      ).user.invite({ email: mail('nobody'), role: 'admin' });
      assert.deepEqual(Object.keys(known), Object.keys(unknown));

      const { token } = known;
      const link = { kind: 'invite', email: mail('ana'), workspace: 'Acme', hasAccount: true };
      const described = async (b: { post: typeof ana.post }) =>
        (await b.post('/auth/link', { token })).body;
      assert.deepEqual(await described(browser()), { ...link, signedIn: null });
      assert.deepEqual(await described(owner), { ...link, signedIn: 'other' });
      assert.deepEqual(await described(ana), { ...link, signedIn: 'same' });

      const wrong = await owner.post('/auth/join', { token, name: 'X', password: PASSWORD });
      assert.equal(wrong.status, 403, 'signed in as someone else');
      assert.match(wrong.body.error, new RegExp(mail('ana')));
      assert.ok(!(await slugs(owner)).includes(acme));

      // Their name is taken there: asked for another, and the link still works.
      await (await sam.api(acme)).assignee.createAgent({ name: `ana ${stamp}` });
      const taken = await ana.post('/auth/join', { token });
      assert.equal(taken.status, 400);
      assert.equal(taken.body.needsName, true);
      const joined = await ana.post('/auth/join', { token, name: 'Ana in Acme' });
      assert.deepEqual(joined.body, { ok: true, workspace: acme });
      const there = (await ana.session(acme)).user;
      assert.deepEqual([there.id, there.name, there.role], [ana.id, 'Ana in Acme', 'admin']);
      const here = (await ana.session()).user;
      assert.deepEqual([here.name, here.role], [`ana ${stamp}`, 'member']);
      assert.equal((await ana.post('/auth/join', { token, name: 'Again' })).status, 404);

      await assert.rejects(invite('ana'), /already in the workspace/);
      const accounts = await db.$count(schema.users, eq(schema.users.email, mail('ana')));
      assert.equal(accounts, 1);
    });

    const bob = await newcomer('bob');
    await t.test('or with its password, whose wrong guesses count', async () => {
      const token = await invite('bob');
      const guesser = browser();
      const join = (b: { post: typeof ana.post }, password: string) =>
        b.post('/auth/join', { token, password });
      for (let i = 0; i < 8; i++) assert.equal((await join(guesser, 'x')).status, 401);
      assert.equal((await join(guesser, PASSWORD)).status, 429);
      // The same count as signing in, so neither gives more tries at the other.
      assert.equal((await guesser.signIn('bob')).status, 429);
      const other = browser();
      assert.equal((await join(other, PASSWORD)).status, 200);
      assert.equal((await other.session(acme)).user.id, bob.id);
      assert.deepEqual(await slugs(bob), ['main', acme]);
    });

    await t.test('someone without an account makes one for that workspace only', async () => {
      const token = await invite('cat');
      const cat = browser();
      const link = (await cat.post('/auth/link', { token })).body;
      assert.deepEqual([link.workspace, link.hasAccount], ['Acme', false]);
      const joined = await cat.post('/auth/join', { token, name: 'Cat', password: PASSWORD });
      assert.deepEqual(joined.body, { ok: true, workspace: acme });
      assert.deepEqual(await slugs(cat), [acme]);
      assert.equal((await cat.session()).user, null, 'not in the first workspace');
      await assert.rejects((await cat.api()).team.list(), code('NOT_FOUND'));
      assert.equal((await owner.signIn('cat')).status, 200);
      await owner.signIn('root');
    });

    await t.test('removing ends one workspace, and the last one ends the session', async () => {
      const acmeApi = await sam.api(acme);
      await acmeApi.user.deactivate({ id: bob.id });
      await assert.rejects((await bob.api(acme)).team.list(), code('NOT_FOUND'));
      assert.ok((await (await bob.api()).team.list()).length, 'still signed in elsewhere');
      assert.deepEqual(await slugs(bob), ['main']);
      await assert.rejects(invite('bob'), /was removed.*Restore/);
      await assert.rejects(acmeApi.user.deactivate({ id: sam.id }), /yourself/);
      await assert.rejects((await ana.api(acme)).user.deactivate({ id: sam.id }), /owner/);

      await (await owner.api()).user.deactivate({ id: bob.id });
      assert.equal((await bob.session()).authenticated, false);
      assert.equal((await bob.signIn('bob')).status, 401);
      await assert.rejects(acmeApi.user.setRole({ id: root.id, role: 'member' }), /not found/);

      await acmeApi.user.reactivate({ id: bob.id });
      assert.equal((await bob.signIn('bob')).status, 200);
      assert.deepEqual(await slugs(bob), [acme]);
      // Out of everywhere, an invite still lets them in, with the password they have.
      await acmeApi.user.deactivate({ id: bob.id });
      const slug = `bobs-${stamp}`;
      await (await sam.api()).workspace.create({ name: 'Bobs', slug, teamKey: 'BOB' });
      const token = await invite('bob', 'member', slug);
      assert.equal((await bob.signIn('bob')).status, 401);
      assert.equal((await bob.post('/auth/join', { token, password: PASSWORD })).status, 200);
      assert.deepEqual(await slugs(bob), [slug]);
    });

    await t.test('an admin resets only who is theirs alone', async () => {
      const acmeApi = await sam.api(acme);
      await assert.rejects(acmeApi.user.resetLink({ id: ana.id }), (e: Error) => {
        assert.match(e.message, /Only the server owner/);
        assert.doesNotMatch(e.message, /Tasks|main/);
        return true;
      });
      const [cat] = await db
        .select({ id: schema.users.id })
        .from(schema.users)
        .where(eq(schema.users.email, mail('cat')));
      const first = await acmeApi.user.resetLink({ id: cat!.id });
      const reset = (token: string) =>
        browser().post('/auth/reset', { token, password: `${PASSWORD} 2` });
      assert.equal((await reset(first.token)).status, 200);

      // Joining another workspace after the link was made ends it, whether opened or used.
      const second = await acmeApi.user.resetLink({ id: cat!.id });
      const catBrowser = browser();
      await catBrowser.signIn('cat', `${PASSWORD} 2`);
      const token = await invite('cat', 'member', 'main', owner);
      assert.equal((await catBrowser.post('/auth/join', { token })).status, 200);
      assert.equal((await browser().post('/auth/link', { token: second.token })).status, 404);
      assert.equal((await reset(second.token)).status, 404);

      // Someone's own workspace counts too, even with an admin of it asking.
      const slug = `cats-${stamp}`;
      await (await catBrowser.api()).workspace.create({ name: 'Cats', slug, teamKey: 'CAT' });
      const admin = await invite('sam', 'admin', slug, catBrowser);
      await sam.post('/auth/join', { token: admin });
      await (await owner.api()).user.deactivate({ id: cat!.id });
      await assert.rejects(acmeApi.user.resetLink({ id: cat!.id }), /Only the server owner/);

      // The server owner can, for a workspace's owner too, but nobody can for them.
      const server = (await owner.api()).server;
      const third = await server.resetLink({ id: sam.id });
      assert.equal((await reset(third.token)).status, 200);
      assert.equal((await sam.signIn('sam', `${PASSWORD} 2`)).status, 200);
      await assert.rejects(server.resetLink({ id: root.id }), code('FORBIDDEN'));
    });

    await t.test('the server owner sees who is there, not what', async () => {
      await assert.rejects((await sam.api(acme)).server.overview(), code('FORBIDDEN'));
      await assert.rejects((await sam.api(acme)).server.suspend({ id: ana.id }), code('FORBIDDEN'));
      await assert.rejects((await sam.api(acme)).server.restore({ id: ana.id }), code('FORBIDDEN'));
      await assert.rejects(
        (await sam.api(acme)).server.resetLink({ id: ana.id }),
        code('FORBIDDEN'),
      );
      await assert.rejects((await sam.api(acme)).apiAccess.get(), code('FORBIDDEN'));
      const { workspaces, accounts } = await (await owner.api()).server.overview();
      const row = workspaces.find((w) => w.name === 'Acme' && w.ownerEmail === mail('sam'))!;
      assert.deepEqual(Object.keys(row).sort(), ['id', 'members', 'name', 'ownerEmail']);
      assert.equal(row.members, 3); // Sam, Ana and Cat; Bob was removed
      const account = accounts.find((a) => a.id === ana.id)!;
      assert.deepEqual(Object.keys(account).sort(), [
        'email',
        'id',
        'isServerOwner',
        'suspendedAt',
        'workspaces',
      ]);
    });

    await t.test(
      'its owner deletes a workspace, with everything in it and nothing else',
      async () => {
        const slug = `gone-${stamp}`;
        const boss = await newcomer('boss');
        const bossHome = await boss.api();
        await bossHome.workspace.create({ name: 'Gone', slug, teamKey: 'GON' });
        const api = await boss.api(slug);
        const [row] = await db
          .select()
          .from(schema.workspaces)
          .where(eq(schema.workspaces.slug, slug));
        const workspaceId = row!.id;

        // Someone who is only there, and an admin who has another workspace too.
        const { token } = await api.user.invite({ email: mail('solo'), role: 'member' });
        const solo = browser();
        await solo.post('/auth/join', { token, name: 'Solo', password: PASSWORD });
        const second = await api.user.invite({ email: mail('sam'), role: 'admin' });
        assert.equal((await sam.post('/auth/join', { token: second.token })).status, 200);
        await api.user.invite({ email: mail('never'), role: 'member' });

        const project = await api.project.create({ name: 'P' });
        const issue = await api.issue.create({
          title: 'I',
          projectId: project.id,
          labels: ['bug'],
        });
        const child = await api.issue.create({ title: 'C', parentRef: issue.id });
        await api.issue.addRelation({ ref: issue.id, kind: 'blocking', otherRef: child.id });
        await api.issue.addComment({ ref: issue.id, body: 'Hello' });
        await api.issue.update({ ref: issue.id, patch: { assignee: 'Robot' } });
        await api.initiative.create({ name: 'Goal', labels: ['big'], projectIds: [project.id] });
        await api.favorite.add({ kind: 'project', id: project.id });
        await api.checklist.add({ text: 'Milk' });
        const ids = { workspaceId, userId: boss.id };
        await db.insert(schema.agentChats).values({ ...ids, title: 'Chat' });
        await db.insert(schema.sidebarPreferences).values({ ...ids, items: [] });
        await db.insert(schema.connectorState).values({ workspaceId, connectorId: 'x' });
        await db
          .insert(schema.externalLinks)
          .values({ workspaceId, issueId: issue.id, source: 'x', externalId: '1' });
        await db
          .insert(schema.issueImages)
          .values({ workspaceId, mime: 'image/png', source: 'user', bytes: Buffer.from('x') });

        const samThere = await sam.api(slug);
        await assert.rejects(samThere.workspace.delete({ name: 'Gone' }), code('FORBIDDEN'));
        await assert.rejects(api.workspace.delete({ name: 'gone' }), code('BAD_REQUEST'));
        const first = await owner.api();
        await assert.rejects(first.workspace.delete({ name: 'x' }), /first workspace/);
        assert.deepEqual((await slugs(boss)).includes(slug), true);

        const tables = await db.execute(sql`
        select table_name from information_schema.columns
         where table_schema = 'public' and column_name = 'workspace_id'`);
        const count = async (at: string) => {
          const counts: Record<string, number> = {};
          for (const { table_name } of tables.rows as { table_name: string }[]) {
            const { rows } = await db.execute(
              sql`select count(*)::int as n from ${sql.identifier(table_name)} where workspace_id = ${at}`,
            );
            counts[table_name] = (rows[0] as { n: number }).n;
          }
          return counts;
        };
        const others = await count(FIRST_WORKSPACE.workspaceId);
        await api.workspace.delete({ name: ' Gone ' });
        assert.deepEqual(
          Object.entries(await count(workspaceId)).filter(([, n]) => n > 0),
          [],
        );
        assert.deepEqual(await count(FIRST_WORKSPACE.workspaceId), others);

        // Those with another workspace go on; whoever had only this one is signed out.
        assert.equal((await slugs(boss)).includes(slug), false);
        assert.equal((await sam.session()).authenticated, true);
        assert.equal((await solo.session()).authenticated, false);
        assert.equal((await solo.signIn('solo')).status, 401);
      },
    );

    await t.test('nobody deletes the only workspace they have', async () => {
      const slug = `only-${stamp}`;
      const lone = await newcomer('lone');
      await (await lone.api()).workspace.create({ name: 'Only', slug, teamKey: 'ONL' });
      await (await owner.api()).user.deactivate({ id: lone.id });
      await assert.rejects(
        (await lone.api(slug)).workspace.delete({ name: 'Only' }),
        /only workspace/,
      );
    });

    await t.test('suspending ends every access; the workspace keeps working', async () => {
      const server = (await owner.api()).server;
      await assert.rejects(server.suspend({ id: root.id }), code('FORBIDDEN'));
      const pending = await invite('dan');
      await server.suspend({ id: sam.id });
      assert.equal((await sam.session()).authenticated, false);
      assert.equal((await sam.signIn('sam', `${PASSWORD} 2`)).status, 401);
      assert.equal((await browser().post('/auth/link', { token: pending })).status, 404);
      const api = await ana.api(acme);
      assert.ok((await api.issue.list({})).length);
      await api.issue.create({ title: 'Without Sam' });
      // An admin sees it, and can't make a link that would let nobody in.
      const suspended = (await api.user.list()).find((p) => p.id === sam.id)!;
      assert.ok(suspended.suspendedAt);
      const eve = await newcomer('eve');
      const mainApi = await owner.api();
      await server.suspend({ id: eve.id });
      await assert.rejects(mainApi.user.resetLink({ id: eve.id }), /suspended/);
      await server.restore({ id: eve.id });
      assert.ok((await mainApi.user.resetLink({ id: eve.id })).token);
      const forSam = await invite('sam', 'member', `race-${stamp}`, ana).catch(() => null);
      if (forSam) {
        const input = { token: forSam, password: `${PASSWORD} 2` };
        assert.equal((await browser().post('/auth/join', input)).status, 403);
      }
      await server.restore({ id: sam.id });
      assert.equal((await sam.session()).authenticated, false, 'old sessions stay ended');
      assert.equal((await sam.signIn('sam', `${PASSWORD} 2`)).status, 200);
      assert.equal((await sam.session(acme)).user.role, 'owner');
    });

    await t.test('nobody new joins while the server owner has no email', async () => {
      const address = mail('root');
      const setAddress = (email: string | null) =>
        db.update(schema.users).set({ email }).where(eq(schema.users.id, root.id));
      const token = await invite('root');
      const known = await invite('eve');
      const accounts = await db.$count(schema.users);
      await setAddress(null); // what a new OWNER_PASSWORD_HASH does
      try {
        const input = { token, name: 'Second', password: PASSWORD };
        for (const [path, body] of [
          ['/auth/link', { token }],
          ['/auth/join', input],
        ] as const) {
          const refused = await browser().post(path, body);
          assert.equal(refused.status, 400);
          assert.match(refused.body.error, /must set their email/);
        }
        await assert.rejects(invite('fay'), /must set their email/);
        assert.equal(await db.$count(schema.users), accounts);
        // Someone with an account isn't held up.
        const eve = await browser().post('/auth/link', { token: known });
        assert.deepEqual([eve.status, eve.body.hasAccount], [200, true]);
      } finally {
        await setAddress(address);
      }
      // The link still works, as the account they have.
      const link = await owner.post('/auth/link', { token });
      assert.deepEqual([link.status, link.body.signedIn], [200, 'same']);
    });

    await t.test("the server owner's Claude plan serves only them", async () => {
      let calls = 0;
      const model = new MockLanguageModelV4({
        doGenerate: async () => {
          calls++;
          throw new Error('mock');
        },
      });
      const deps = { model, provider: 'claude-code' as const };
      const [ws] = await db
        .select({ workspaceId: schema.workspaces.id })
        .from(schema.workspaces)
        .where(eq(schema.workspaces.slug, acme));
      const api = await sam.api(acme);
      await api.triage.workspace.enable({ key: 'WTR' });
      const actor = { ...ws!, source: 'mcp', userId: sam.id };
      const issue = await createIssue({ title: 'Waiting' }, actor);
      const refused = await getSuggestions(issue.id, actor, {}, deps);
      assert.equal(refused.available, false);
      assert.equal(calls, 0);
      // Another provider: asked.
      await getSuggestions(issue.id, actor, {}, { ...deps, provider: 'anthropic' });
      assert.ok(calls > 0);
      const before = calls;
      const token = await invite('root');
      assert.equal((await owner.post('/auth/join', { token })).status, 200);
      await getSuggestions(issue.id, actor, { refresh: true }, deps);
      assert.equal(calls, before, 'sharing a workspace with them changes nothing');
      await getSuggestions(issue.id, { ...actor, userId: root.id }, { refresh: true }, deps);
      assert.ok(calls > before);
    });

    await pool.end();
  },
);
