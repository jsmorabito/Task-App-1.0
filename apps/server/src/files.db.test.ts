import assert from 'node:assert/strict';
import { test } from 'node:test';

// Needs a Postgres it may write to: TEST_DATABASE_URL=postgres://…/taskapp_test (never the real one).
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && /test|scratch/i.test(new URL(url).pathname);

test(
  'images: uploading and opening them, and who may',
  { skip: !safe && 'set TEST_DATABASE_URL to a test/scratch database' },
  async (t) => {
    process.env.DATABASE_URL = url; // read when `db` is first imported, below
    process.env.OWNER_PASSWORD_HASH = 'scrypt$00$00'; // sign-in on
    process.env.SESSION_SECRET = 'x'.repeat(48);
    process.env.API_TOKEN = 'machine-token';
    const { runMigrations } = await import('./db/migrate');
    const { db, pool, schema } = await import('./db');
    const { and, eq } = await import('drizzle-orm');
    const { createSessionToken } = await import('./auth-core');
    const { fileRoutes } = await import('./routes/files');
    const { MAX_IMAGE_BYTES } = await import('./services/images');
    const { FIRST_WORKSPACE } = await import('./services/scope');
    const { serverOwner } = await import('./services/users');
    await runMigrations();
    t.after(() => pool.end());

    const stamp = Date.now().toString(36);
    const cookieOf = (id: string, v: number) => ({
      cookie: `session=${createSessionToken('x'.repeat(48), { uid: id, v })}`,
    });
    const slug = `images-${stamp}`;
    const [workspace] = await db
      .insert(schema.workspaces)
      .values({ slug, name: 'Images' })
      .returning();
    const theirs = { workspaceId: workspace!.id };
    /** Someone new, in these workspaces. */
    const person = async (name: string, ...scopes: { workspaceId: string }[]) => {
      const [user] = await db
        .insert(schema.users)
        .values({ email: `${name}-${stamp}@example.com` })
        .returning();
      for (const scope of scopes) {
        await db.insert(schema.memberships).values({ ...scope, userId: user!.id, role: 'member' });
        await db
          .insert(schema.assignees)
          .values({ ...scope, userId: user!.id, kind: 'person', name: `${name} ${stamp}` });
      }
      return { id: user!.id, headers: cookieOf(user!.id, user!.sessionVersion) };
    };
    const sam = await person('sam', theirs);
    const kim = await person('kim', theirs, FIRST_WORKSPACE);
    const outsider = await person('outsider', FIRST_WORKSPACE);
    const root = await serverOwner();
    const [rootRow] = await db.select().from(schema.users).where(eq(schema.users.id, root.id));
    const owner = { headers: cookieOf(root.id, rootRow!.sessionVersion) };
    const token = { headers: { authorization: 'Bearer machine-token' } };

    const png = Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), Buffer.from('pixels')]);
    const upload = (
      headers: Record<string, string>,
      body: Buffer = png,
      type = 'image/png',
      at: string | null = slug,
    ) =>
      fileRoutes.request('/files', {
        method: 'POST',
        headers: { ...headers, 'content-type': type, ...(at !== null && { 'x-workspace': at }) },
        body: new Uint8Array(body),
      });
    const open = (id: string, headers: Record<string, string> = {}) =>
      fileRoutes.request(`/files/${id}`, { headers });
    const count = async () =>
      (await db.select({ id: schema.issueImages.id }).from(schema.issueImages)).length;

    const res = await upload(sam.headers);
    assert.equal(res.status, 201);
    const { id } = (await res.json()) as { id: string };

    await t.test('everyone in the workspace can open it, exactly as it was sent', async () => {
      for (const who of [sam, kim]) {
        const got = await open(id, who.headers);
        assert.equal(got.status, 200);
        assert.deepEqual(Buffer.from(await got.arrayBuffer()), png);
        assert.equal(got.headers.get('content-type'), 'image/png');
        assert.equal(got.headers.get('x-content-type-options'), 'nosniff');
        assert.match(got.headers.get('cache-control')!, /^private, .*immutable/);
        assert.match(got.headers.get('content-security-policy')!, /sandbox/);
      }
      const [row] = await db
        .select({ workspaceId: schema.issueImages.workspaceId, userId: schema.issueImages.userId })
        .from(schema.issueImages)
        .where(eq(schema.issueImages.id, id));
      assert.deepEqual(row, { ...theirs, userId: sam.id });
    });

    await t.test('nobody else can, and it looks like it does not exist', async () => {
      const missing = await (await open(crypto.randomUUID(), sam.headers)).json();
      // The server owner and the API token, which acts for them, are not in it either.
      for (const who of [outsider, owner, token]) {
        const got = await open(id, who.headers);
        assert.equal(got.status, 404);
        assert.deepEqual(await got.json(), missing);
      }
      assert.equal((await open(id)).status, 401);
      assert.equal((await open(id, { authorization: 'Bearer wrong' })).status, 401);
      assert.equal((await open('not-an-id', sam.headers)).status, 404);
    });

    await t.test('the API token adds and opens the server owner’s', async () => {
      const mine = await upload(token.headers, png, 'image/png', null);
      assert.equal(mine.status, 201);
      const { id: machine } = (await mine.json()) as { id: string };
      assert.equal((await open(machine, token.headers)).status, 200);
      assert.equal((await open(machine, owner.headers)).status, 200);
      assert.equal((await open(machine, outsider.headers)).status, 200);
      assert.equal((await open(machine, sam.headers)).status, 404);
    });

    await t.test('refused uploads store nothing', async () => {
      const before = await count();
      const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>');
      assert.equal((await upload({})).status, 401);
      assert.equal((await upload(outsider.headers)).status, 404);
      assert.equal((await upload(owner.headers)).status, 404);
      assert.equal((await upload(sam.headers, png, 'image/png', null)).status, 404);
      assert.equal((await upload(sam.headers, svg, 'image/png')).status, 400);
      assert.equal((await upload(sam.headers, svg, 'image/svg+xml')).status, 400);
      assert.equal((await upload(sam.headers, Buffer.alloc(0))).status, 400);
      assert.equal((await upload(sam.headers, png, 'text/plain')).status, 415);
      const big = Buffer.concat([png, Buffer.alloc(MAX_IMAGE_BYTES)]);
      assert.equal((await upload(sam.headers, big)).status, 413);
      assert.equal(await count(), before);
    });

    await t.test('someone removed from the workspace loses its images', async () => {
      await db
        .update(schema.memberships)
        .set({ deactivatedAt: new Date() })
        .where(
          and(
            eq(schema.memberships.userId, kim.id),
            eq(schema.memberships.workspaceId, theirs.workspaceId),
          ),
        );
      assert.equal((await open(id, kim.headers)).status, 404);
      assert.equal((await open(id, sam.headers)).status, 200);
    });
  },
);
