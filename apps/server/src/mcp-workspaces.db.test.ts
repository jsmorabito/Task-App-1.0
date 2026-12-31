import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js';

// Opt-in, like the other *.db.test.ts files: TEST_DATABASE_URL must name a test/scratch database.
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && /test|scratch/i.test(new URL(url).pathname);

test(
  'mcp: a connection reaches one workspace, at its own address or picked on the consent page',
  { skip: !safe && 'set TEST_DATABASE_URL to a test/scratch database' },
  async (t) => {
    process.env.DATABASE_URL = url; // read when `db` is first imported, below
    process.env.API_TOKEN = 'machine-token';
    process.env.PUBLIC_BASE_URL = 'https://tasks.example.com/';
    const { runMigrations } = await import('./db/migrate');
    const { db, pool, schema } = await import('./db');
    const { and, eq } = await import('drizzle-orm');
    const { serve } = await import('@hono/node-server');
    const { Hono } = await import('hono');
    const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
    const { StreamableHTTPClientTransport } =
      await import('@modelcontextprotocol/sdk/client/streamableHttp.js');
    const { UnauthorizedError } = await import('@modelcontextprotocol/sdk/client/auth.js');
    const { NO_WORKSPACE } = await import('./auth');
    const { mcpRoutes } = await import('./routes/mcp');
    const { oauthRoutes } = await import('./routes/oauth');
    const { generateToken, hashToken } = await import('./services/oauth-core');
    const { FIRST_WORKSPACE } = await import('./services/scope');
    const { createTeam, ensureDefaultTeam } = await import('./services/teams');
    const { personIn, serverOwner, serverOwnerWorkspace } = await import('./services/users');
    const { createWorkspace } = await import('./services/workspaces');
    const { appRouter } = await import('./trpc');

    await runMigrations();
    await ensureDefaultTeam(FIRST_WORKSPACE);
    const stamp = Date.now().toString(36);
    const owner = await serverOwner();
    const slug = `mcp-${stamp}`;
    await createWorkspace(owner.id, { name: 'Acme', slug, teamKey: 'TSK' });
    const acme = (await serverOwnerWorkspace({ slug }))!;
    // A team only each has, to tell which one answered.
    const key = (letter: string) =>
      letter +
      stamp
        .slice(-4)
        .toUpperCase()
        .replace(/[^A-Z]/g, 'Q');
    const [mainKey, acmeKey] = [key('M'), key('A')];
    await createTeam({ name: `Main ${stamp}`, key: mainKey }, FIRST_WORKSPACE);
    await createTeam({ name: `Acme ${stamp}`, key: acmeKey }, acme);
    const others = `others-${stamp}`;
    await db.insert(schema.workspaces).values({ slug: others, name: 'Others' });

    // The server owner's browser: the consent page sends no workspace, so it is in the first one.
    const person = (await personIn(owner.id, FIRST_WORKSPACE))!;
    const browser = appRouter.createCaller({ auth: 'session', account: owner, person });
    const inAcme = appRouter.createCaller({
      auth: 'session',
      account: owner,
      person: (await personIn(owner.id, acme))!,
    });

    const app = new Hono().route('/', mcpRoutes).route('/', oauthRoutes);
    const { server, origin } = await new Promise<{
      server: ReturnType<typeof serve>;
      origin: string;
    }>((resolve) => {
      const started = serve({ fetch: app.fetch, port: 0, hostname: '127.0.0.1' }, ({ port }) =>
        resolve({ server: started, origin: `http://127.0.0.1:${port}` }),
      );
    });

    type Consent = Parameters<typeof browser.oauth.approve>[0];
    /** What the browser is sent to, as the consent page reads it. */
    const consentAt = async (authorizeUrl: URL): Promise<Consent> => {
      const res = await fetch(authorizeUrl, { redirect: 'manual' });
      const page = new URL(res.headers.get('location')!, origin);
      assert.equal(page.pathname, '/connect');
      const q = (name: string) => page.searchParams.get(name) ?? undefined;
      return {
        clientId: q('client_id')!,
        redirectUri: q('redirect_uri')!,
        codeChallenge: q('code_challenge')!,
        codeChallengeMethod: q('code_challenge_method')!,
        responseType: q('response_type')!,
        state: q('state'),
        resource: q('resource'),
      };
    };

    const clients: InstanceType<typeof Client>[] = [];
    /** An MCP client as Claude is one: it finds out how to sign in, registers and gets its tokens. */
    const connect = async (path: string, name: string, pick?: string, sendsResource = true) => {
      const saved: Record<string, unknown> = {};
      let consent: Consent | undefined;
      const provider: OAuthClientProvider = {
        redirectUrl: 'https://example.com/cb',
        clientMetadata: { client_name: name, redirect_uris: ['https://example.com/cb'] },
        clientInformation: () => saved.client as never,
        saveClientInformation: (v) => void (saved.client = v),
        tokens: () => saved.tokens as never,
        saveTokens: (v) => void (saved.tokens = v),
        codeVerifier: () => saved.verifier as string,
        saveCodeVerifier: (v) => void (saved.verifier = v),
        redirectToAuthorization: async (to) => void (consent = await consentAt(to)),
        ...(!sendsResource && { validateResourceURL: async () => undefined }),
      };
      const transport = () =>
        new StreamableHTTPClientTransport(new URL(origin + path), { authProvider: provider });
      const first = transport();
      await assert.rejects(
        new Client({ name, version: '1' }).connect(first),
        (e) => e instanceof UnauthorizedError,
      );
      const page = await browser.oauth.request(consent!);
      const { code } = await browser.oauth.approve({ ...consent!, workspace: pick });
      await first.finishAuth(code);
      const client = new Client({ name, version: '1' });
      await client.connect(transport());
      clients.push(client);
      const call = async (tool: string, args: Record<string, unknown> = {}) => {
        const res = await client.callTool({ name: tool, arguments: args });
        return JSON.parse((res.content as { text: string }[])[0]!.text);
      };
      const teams = async () => ((await call('list_teams')) as { key: string }[]).map((x) => x.key);
      const { access_token: token } = saved.tokens as { access_token: string };
      return { page, consent: consent!, call, teams, token, clientId: consent!.clientId };
    };
    const raw = async (path: string, token?: string) => {
      const res = await fetch(origin + path, {
        method: 'POST',
        headers: {
          ...(token && { authorization: `Bearer ${token}` }),
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name: 'list_teams', arguments: {} },
        }),
      });
      return { status: res.status, text: await res.text(), headers: res.headers };
    };

    try {
      await t.test('at /mcp the workspace is picked on the consent page', async () => {
        const app = await connect('/mcp', `Picker ${stamp}`, slug);
        const offered = app.page.workspaces.map((w) => w.slug);
        assert.equal(offered[0], 'main', 'the first is suggested');
        assert.ok(offered.includes(slug) && !offered.includes(others));
        assert.ok((await app.teams()).includes(acmeKey));
        assert.ok(!(await app.teams()).includes(mainKey));

        const made = await app.call('create_issue', { title: `By Claude ${stamp}` });
        assert.equal(
          made.url,
          `https://tasks.example.com/w/${slug}/issue/${made.identifier}`,
          'links open that workspace',
        );
        const [row] = await db.select().from(schema.issues).where(eq(schema.issues.id, made.id));
        assert.equal(row!.workspaceId, acme.workspaceId);

        const again = await browser.oauth.request(app.consent);
        const connected = again.workspaces.filter((w) => w.connected).map((w) => w.slug);
        assert.deepEqual(connected, [slug], 'the page says where it is connected already');
      });

      await t.test('two addresses are two connections, disconnected one by one', async () => {
        const main = await connect('/mcp/main', 'Claude');
        const other = await connect(`/mcp/${slug}`, 'Claude');
        assert.deepEqual(
          main.page.workspaces.map((w) => w.slug),
          ['main'],
        );
        assert.deepEqual(
          other.page.workspaces.map((w) => w.name),
          ['Acme'],
        );
        assert.ok((await main.teams()).includes(mainKey));
        assert.ok((await other.teams()).includes(acmeKey));

        // A token at the other's address; at the plain one it keeps to its own workspace.
        for (const [path, token] of [
          ['/mcp/main', other.token],
          [`/mcp/${slug}`, main.token],
          ['/mcp/no-such-workspace', main.token],
        ] as const) {
          const got = await raw(path, token);
          assert.equal(got.status, 403, path);
          assert.ok(!got.text.includes(mainKey) && !got.text.includes(acmeKey));
        }
        assert.ok((await raw('/mcp', other.token)).text.includes(acmeKey));

        const listed = async (who: typeof browser) =>
          (await who.oauth.connections()).connections.map((c) => c.clientId);
        assert.ok((await listed(browser)).includes(main.clientId));
        assert.ok(!(await listed(browser)).includes(other.clientId));
        assert.ok((await listed(inAcme)).includes(other.clientId));
        await inAcme.oauth.disconnect({ clientId: other.clientId });
        assert.equal((await raw(`/mcp/${slug}`, other.token)).status, 401);
        assert.ok((await main.teams()).includes(mainKey));
      });

      await t.test('an app that sends no resource still gets its address’s workspace', async () => {
        const app = await connect(`/mcp/${slug}`, 'Older', undefined, false);
        assert.deepEqual(
          app.page.workspaces.map((w) => w.slug),
          [slug],
          'nothing else to pick by mistake',
        );
        assert.ok((await app.teams()).includes(acmeKey));
        const plain = await connect('/mcp', 'Older', slug, false);
        assert.equal(plain.consent.resource, undefined);
        assert.ok(plain.page.workspaces.length > 1);
        for (const path of [
          '/.well-known/oauth-authorization-server/mcp/Not%22a%20slug',
          '/oauth/authorize/Not%22a%20slug',
        ]) {
          assert.equal((await fetch(origin + path)).status, 404, path);
        }
      });

      await t.test('the address decides, and a workspace one isn’t in is refused', async () => {
        const { consent } = await connect('/mcp/main', 'Fixed');
        const elsewhere = { message: /for another workspace/ };
        await assert.rejects(browser.oauth.approve({ ...consent, workspace: slug }), elsewhere);
        const missing = { message: NO_WORKSPACE };
        for (const name of [others, 'no-such-workspace']) {
          const resource = `${origin}/mcp/${name}`;
          await assert.rejects(browser.oauth.request({ ...consent, resource }), missing);
          await assert.rejects(browser.oauth.approve({ ...consent, resource }), missing);
          const picked = { ...consent, resource: undefined, workspace: name };
          await assert.rejects(browser.oauth.approve(picked), missing);
        }
      });

      await t.test('without a token every address answers alike', async () => {
        for (const name of ['main', slug, others, 'no-such-workspace']) {
          const got = await raw(`/mcp/${name}`);
          assert.equal(got.status, 401);
          const metadata = `${origin}/.well-known/oauth-protected-resource/mcp/${name}`;
          assert.equal(
            got.headers.get('www-authenticate'),
            `Bearer resource_metadata="${metadata}"`,
          );
          const { resource } = (await (await fetch(metadata)).json()) as { resource: string };
          assert.equal(resource, `${origin}/mcp/${name}`);
        }
        assert.equal((await raw('/mcp/Not%22a%20slug')).status, 404);
      });

      await t.test('API_TOKEN reaches the first, or one the server owner is in', async () => {
        assert.ok((await raw('/mcp', 'machine-token')).text.includes(mainKey));
        assert.ok((await raw('/mcp/main', 'machine-token')).text.includes(mainKey));
        assert.ok((await raw(`/mcp/${slug}`, 'machine-token')).text.includes(acmeKey));
        for (const name of [others, 'no-such-workspace']) {
          assert.equal((await raw(`/mcp/${name}`, 'machine-token')).status, 404);
        }
      });

      await t.test('a connection from before there were several still works', async () => {
        const [clientId, token] = [generateToken(16), generateToken(32)];
        await db
          .insert(schema.oauthClients)
          .values({ clientId, clientName: 'Old', redirectUris: ['https://example.com/cb'] });
        await db.insert(schema.oauthTokens).values({
          // What the migrations gave every row there was.
          workspaceId: FIRST_WORKSPACE.workspaceId,
          userId: owner.id,
          clientId,
          accessHash: hashToken(token),
          refreshHash: hashToken(generateToken(32)),
          scope: 'tasks',
          accessExpiresAt: new Date(Date.now() + 60_000),
          refreshExpiresAt: new Date(Date.now() + 60_000),
        });
        assert.ok((await raw('/mcp', token)).text.includes(mainKey));
      });

      await t.test('it stops while whoever approved it isn’t in the workspace', async () => {
        const { token } = await connect('/mcp', 'Leaving', slug);
        const access = (deactivatedAt: Date | null) =>
          db
            .update(schema.memberships)
            .set({ role: 'member', deactivatedAt })
            .where(
              and(
                eq(schema.memberships.workspaceId, acme.workspaceId),
                eq(schema.memberships.userId, owner.id),
              ),
            );
        await access(new Date());
        assert.equal((await raw('/mcp', token)).status, 403);
        assert.equal((await raw(`/mcp/${slug}`, 'machine-token')).status, 404);
        await access(null);
        assert.ok((await raw('/mcp', token)).text.includes(acmeKey));
      });
    } finally {
      await Promise.all(clients.map((c) => c.close()));
      server.close();
      if ('closeAllConnections' in server) server.closeAllConnections();
      await pool.end();
    }
  },
);
