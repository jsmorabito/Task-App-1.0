import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

// Opt-in, like the other *.db.test.ts files: TEST_DATABASE_URL must name a test/scratch database.
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && /test|scratch/i.test(new URL(url).pathname);

test(
  'connectors: webhooks, pulls and the Obsidian sync work in one workspace',
  { skip: !safe && 'set TEST_DATABASE_URL to a test/scratch database' },
  async (t) => {
    process.env.DATABASE_URL = url; // read when `db` is first imported, below
    process.env.API_TOKEN = 'machine-token';
    process.env.OBSIDIAN_VAULT_PATH = '';
    process.env.OBSIDIAN_FOLDER = '';
    process.env.OBSIDIAN_WORKSPACE = '';
    const { runMigrations } = await import('./db/migrate');
    const { db, pool, schema } = await import('./db');
    const { and, eq } = await import('drizzle-orm');
    const { getConnector } = await import('@task-app/connectors');
    const { connectorRoutes } = await import('./routes/connectors');
    const { NO_WORKSPACE } = await import('./auth');
    const runtime = await import('./services/connector-runtime');
    const { createIssue, getIssue, updateIssue } = await import('./services/issues');
    const { FIRST_WORKSPACE } = await import('./services/scope');
    const { ensureDefaultTeam } = await import('./services/teams');
    const { serverOwner, serverOwnerWorkspace } = await import('./services/users');
    const { createWorkspace } = await import('./services/workspaces');

    await runMigrations();
    await ensureDefaultTeam(FIRST_WORKSPACE);
    const stamp = Date.now().toString(36);
    const owner = await serverOwner();
    const slug = `acme-${stamp}`;
    await createWorkspace(owner.id, { name: 'Acme', slug, teamKey: 'TSK' });
    const acme = (await serverOwnerWorkspace({ slug }))!;
    const main = { ...FIRST_WORKSPACE, slug: 'main' };
    // One the server owner isn't in.
    const others = `others-${stamp}`;
    await db.insert(schema.workspaces).values({ slug: others, name: 'Others' });

    const post = async (path: string, body: unknown = {}) => {
      const res = await connectorRoutes.request(path, {
        method: 'POST',
        headers: { authorization: 'Bearer machine-token', 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      return { status: res.status, body: (await res.json()) as Record<string, unknown> };
    };
    const titled = (title: string) =>
      db.select().from(schema.issues).where(eq(schema.issues.title, title));
    const as = (scope: { workspaceId: string }) => ({
      workspaceId: scope.workspaceId,
      source: 'user',
      userId: owner.id,
    });

    await t.test('a webhook creates its issue in the workspace it names', async () => {
      const title = `Hook ${stamp}`;
      const hook = (query: string) =>
        post(`/webhooks/generic${query}`, { title, source: 'test', externalId: `x-${stamp}` });
      assert.equal((await hook(`?workspace=${slug}`)).status, 201);
      assert.deepEqual(
        (await titled(title)).map((i) => i.workspaceId),
        [acme.workspaceId],
      );
      // The same external id, for the first workspace (named or not): an issue of its own, once.
      assert.equal((await hook('')).status, 201);
      assert.equal((await hook('?workspace=main')).status, 200, 'seen before');
      assert.deepEqual(
        (await titled(title)).map((i) => i.workspaceId).toSorted(),
        [main.workspaceId, acme.workspaceId].toSorted(),
      );
    });

    await t.test('an unknown workspace is refused, and nothing is created', async () => {
      const title = `Lost ${stamp}`;
      for (const name of ['no-such-workspace', others, slug.toUpperCase(), '']) {
        const got = await post(`/webhooks/generic?workspace=${name}`, { title });
        assert.deepEqual(got, { status: 404, body: { error: NO_WORKSPACE } }, name);
        const pull = await post(`/connectors/obsidian/pull?workspace=${name}`);
        assert.deepEqual(pull, { status: 404, body: { error: NO_WORKSPACE } }, name);
      }
      assert.equal((await titled(title)).length, 0);
    });

    // ── Obsidian, on scratch vaults ────────────────────────────────────────────────
    const root = await mkdtemp(join(tmpdir(), 'task-app-vault-'));
    const newVault = async (name: string) => {
      await mkdir(join(root, name, '.obsidian'), { recursive: true });
      return join(root, name);
    };
    const notes = async (vault: string, folder = 'Tasks') =>
      (await readdir(join(vault, folder)).catch(() => [])).filter((f) => f.endsWith('.md'));
    const start = async (settings: Record<string, string>) => {
      await runtime.stopConnectors();
      Object.assign(process.env, {
        OBSIDIAN_WORKSPACE: '',
        OBSIDIAN_FOLDER: '',
        ...settings,
      });
      await runtime.startConnectors();
    };
    const obsidian = getConnector('obsidian')!;
    const statusIn = (scope: { workspaceId: string }) => runtime.connectorStatus(obsidian, scope);
    const until = async (what: string, done: () => Promise<boolean>) => {
      for (let i = 0; i < 200; i++) {
        if (await done()) return;
        await new Promise((r) => setTimeout(r, 25));
      }
      assert.fail(`never happened: ${what}`);
    };
    const has = (list: string[], title: string) => list.some((f) => f.includes(title));

    try {
      await t.test('the vault has only its own workspace’s issues', async () => {
        const vault = await newVault('acme');
        await createIssue({ title: `Main before ${stamp}` }, as(main));
        const own = await createIssue({ title: `Acme before ${stamp}` }, as(acme));
        await start({ OBSIDIAN_VAULT_PATH: vault, OBSIDIAN_WORKSPACE: slug });
        assert.equal(statusIn(acme).state, 'active');
        assert.deepEqual(statusIn(main), {
          state: 'disabled',
          detail: 'Not set up for this workspace',
        });
        assert.ok(has(await notes(vault), `Acme before ${stamp}`));
        assert.ok(!has(await notes(vault), `Main before ${stamp}`));

        // While it runs: the other workspace's change first, so its note would be there by the time
        // the second one's is.
        const theirs = await createIssue({ title: `Main during ${stamp}` }, as(main));
        await updateIssue(theirs.id, { priority: 1 }, as(main));
        await createIssue({ title: `Acme during ${stamp}` }, as(acme));
        await until('a note for Acme’s new issue', async () =>
          has(await notes(vault), `Acme during ${stamp}`),
        );
        assert.ok(!(await notes(vault)).some((f) => f.includes('Main')));

        // The other way: a new note becomes an Acme issue, and an edit reaches Acme's issue only.
        await writeFile(join(vault, 'Tasks', `From note ${stamp}.md`), 'Hello');
        await until('an issue from the note', async () =>
          (await titled(`From note ${stamp}`)).some((i) => i.workspaceId === acme.workspaceId),
        );
        assert.equal((await titled(`From note ${stamp}`)).length, 1);
        const file = join(vault, 'Tasks', `${own.identifier} Acme before ${stamp}.md`);
        await writeFile(file, `${await readFile(file, 'utf8')}\nEdited in the vault\n`);
        await until('the edit', async () =>
          /Edited in the vault/.test((await getIssue(own.id, acme)).description ?? ''),
        );

        // "Sync now" works there and nowhere else.
        assert.equal((await post(`/connectors/obsidian/pull?workspace=${slug}`)).status, 200);
        assert.equal((await post('/connectors/obsidian/pull')).status, 404);
      });

      await t.test('a wrong workspace shows an error everywhere and syncs nothing', async () => {
        const vault = await newVault('wrong');
        for (const name of ['no-such-workspace', others]) {
          await start({ OBSIDIAN_VAULT_PATH: vault, OBSIDIAN_WORKSPACE: name });
          for (const scope of [main, acme]) {
            assert.deepEqual(statusIn(scope), {
              state: 'error',
              detail: "OBSIDIAN_WORKSPACE isn't the address of a workspace the server owner is in",
            });
          }
          assert.equal((await post('/connectors/obsidian/pull')).status, 404);
        }
        assert.deepEqual(await readdir(vault), ['.obsidian'], 'not even the folder');
      });

      await t.test('without the setting it is the first workspace, as before', async () => {
        const vault = await newVault('main');
        await start({ OBSIDIAN_VAULT_PATH: vault });
        assert.equal(statusIn(main).state, 'active');
        assert.ok(has(await notes(vault), `Main before ${stamp}`));
        assert.ok(!has(await notes(vault), `Acme before ${stamp}`));
      });

      await t.test('a folder with another workspace’s notes is left alone', async () => {
        // Both workspaces have a TSK-1: merged by identifier, one's text would land in the other's.
        const vault = join(root, 'main');
        const before = (await notes(vault)).toSorted();
        const pointed = { OBSIDIAN_VAULT_PATH: vault, OBSIDIAN_WORKSPACE: slug };
        const count = () =>
          db.$count(schema.issues, eq(schema.issues.workspaceId, acme.workspaceId));
        const issues = await count();
        // Unmarked: a folder synced by the version before this one, by a workspace that has synced
        // elsewhere and by one new to syncing.
        for (const folder of ['marked', 'unmarked', 'unmarked, never synced']) {
          await runtime.stopConnectors();
          if (folder === 'unmarked') await rm(join(vault, 'Tasks', '.task-app-workspace'));
          if (folder === 'unmarked, never synced') {
            await db
              .delete(schema.connectorState)
              .where(
                and(
                  eq(schema.connectorState.workspaceId, acme.workspaceId),
                  eq(schema.connectorState.connectorId, 'obsidian'),
                ),
              );
          }
          await start(pointed);
          assert.equal(statusIn(acme).state, 'error');
          assert.match(statusIn(acme).detail ?? '', /another workspace's/, folder);
          assert.deepEqual((await notes(vault)).toSorted(), before);
          assert.equal(await count(), issues);
        }
        // Another folder of the same vault is fine, and the first workspace still gets its own back.
        await start({ ...pointed, OBSIDIAN_FOLDER: 'Acme' });
        assert.equal(statusIn(acme).state, 'active');
        assert.ok(has(await notes(vault, 'Acme'), `Acme before ${stamp}`));
        await start({ OBSIDIAN_VAULT_PATH: vault });
        assert.equal(statusIn(main).state, 'active', 'unmarked, but its own notes');

        // Acme's folder lost its marker: the first workspace doesn't take it either.
        await runtime.stopConnectors();
        await rm(join(vault, 'Acme', '.task-app-workspace'));
        const acmes = (await notes(vault, 'Acme')).toSorted();
        await start({ OBSIDIAN_VAULT_PATH: vault, OBSIDIAN_FOLDER: 'Acme' });
        assert.equal(statusIn(main).state, 'error');
        assert.deepEqual((await notes(vault, 'Acme')).toSorted(), acmes);
      });

      await t.test('a sync folder inside another workspace’s', async () => {
        const vault = await newVault('nested');
        const inner = { OBSIDIAN_VAULT_PATH: vault, OBSIDIAN_FOLDER: 'Tasks/Acme' };
        await start({ ...inner, OBSIDIAN_WORKSPACE: slug });
        assert.equal(statusIn(acme).state, 'active');
        await runtime.stopConnectors();
        await writeFile(join(vault, 'Tasks', 'Acme', `Inner ${stamp}.md`), 'Acme’s');
        const mains = () =>
          db.$count(schema.issues, eq(schema.issues.workspaceId, main.workspaceId));
        const before = await mains();
        const inside = (await notes(vault, 'Tasks/Acme')).toSorted();

        // The scan and then the watcher of the folder around it pass it by.
        await start({ OBSIDIAN_VAULT_PATH: vault });
        assert.equal(statusIn(main).state, 'active');
        await writeFile(join(vault, 'Tasks', 'Acme', `Inner later ${stamp}.md`), 'Acme’s');
        await new Promise((r) => setTimeout(r, 1000));
        await writeFile(join(vault, 'Tasks', `Outer ${stamp}.md`), 'Main’s');
        await until('an issue from the outer note', async () =>
          (await titled(`Outer ${stamp}`)).some((i) => i.workspaceId === main.workspaceId),
        );
        assert.equal(await mains(), before + 1);
        assert.equal((await titled(`Inner ${stamp}`)).length, 0);
        assert.equal((await titled(`Inner later ${stamp}`)).length, 0);
        assert.deepEqual(
          (await notes(vault, 'Tasks/Acme')).filter((f) => !f.includes('later')).toSorted(),
          inside,
        );

        // Its own folder stays usable; a new one inside the first workspace's is refused.
        await start({ ...inner, OBSIDIAN_WORKSPACE: slug });
        assert.equal(statusIn(acme).state, 'active');
        await start({ ...inner, OBSIDIAN_FOLDER: 'Tasks/New', OBSIDIAN_WORKSPACE: slug });
        assert.equal(statusIn(acme).state, 'error');
        assert.match(statusIn(acme).detail ?? '', /another workspace's notes/);
      });

      await t.test('it stops copying once the server owner has left the workspace', async () => {
        const vault = await newVault('left');
        await start({ OBSIDIAN_VAULT_PATH: vault, OBSIDIAN_WORKSPACE: slug });
        const membership = and(
          eq(schema.memberships.workspaceId, acme.workspaceId),
          eq(schema.memberships.userId, owner.id),
        );
        await db
          .update(schema.memberships)
          .set({ role: 'member', deactivatedAt: new Date() })
          .where(membership);
        await createIssue({ title: `Private ${stamp}` }, as(acme));
        await until('the refusal', async () =>
          /no access to this workspace/.test(statusIn(acme).detail ?? ''),
        );
        assert.ok(!has(await notes(vault), 'Private'));
      });
    } finally {
      await runtime.stopConnectors();
      await rm(root, { recursive: true, force: true });
      await pool.end();
    }
  },
);
