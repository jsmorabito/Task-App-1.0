import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';

// Opt-in, like the other *.db.test.ts files: TEST_DATABASE_URL must name a test/scratch database.
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && /test|scratch/i.test(new URL(url).pathname);

test(
  'calendar: each workspace has its own feed address',
  { skip: !safe && 'set TEST_DATABASE_URL to a test/scratch database' },
  async (t) => {
    process.env.DATABASE_URL = url; // read when `db` is first imported, below
    process.env.SESSION_SECRET = 's'.repeat(48);
    process.env.CALENDAR_TOKEN = '';
    const { runMigrations } = await import('./db/migrate');
    const { db, pool, schema } = await import('./db');
    const { and, eq } = await import('drizzle-orm');
    const { env } = await import('./env');
    const { calendarRoutes } = await import('./routes/calendar');
    const { calendarFeed } = await import('./services/calendar');
    const { createIssue } = await import('./services/issues');
    const { FIRST_WORKSPACE } = await import('./services/scope');
    const { ensureDefaultTeam } = await import('./services/teams');
    const { serverOwner, serverOwnerWorkspace } = await import('./services/users');
    const { createWorkspace } = await import('./services/workspaces');

    await runMigrations();
    await ensureDefaultTeam(FIRST_WORKSPACE);
    const stamp = Date.now().toString(36);
    const owner = await serverOwner();
    const slug = `cal-${stamp}`;
    await createWorkspace(owner.id, { name: 'Acme', slug, teamKey: 'TSK' });
    const acme = (await serverOwnerWorkspace({ slug }))!;
    const main = (await serverOwnerWorkspace(FIRST_WORKSPACE))!;
    for (const [title, scope] of [
      [`Main due ${stamp}`, FIRST_WORKSPACE],
      [`Acme due ${stamp}`, acme],
    ] as const) {
      const by = { workspaceId: scope.workspaceId, source: 'user', userId: owner.id };
      await createIssue({ title, dueDate: '2026-10-01' }, by);
    }

    const get = async (path: string) => {
      const res = await calendarRoutes.request(`https://tasks.example.com${path}`);
      // Long lines are folded in the file.
      return { status: res.status, text: (await res.text()).replaceAll('\r\n ', '') };
    };
    const tokenIn = (path: string) => new URLSearchParams(path.split('?')[1]).get('token')!;
    const [mainPath, acmePath] = await Promise.all(
      [main, acme].map(async (who) => (await calendarFeed(who)).path),
    );

    await t.test('a feed has its own workspace’s issues, linking there', async () => {
      const main = await get(mainPath!);
      assert.equal(main.status, 200);
      assert.ok(
        main.text.includes(`Main due ${stamp}`) && !main.text.includes(`Acme due ${stamp}`),
      );
      assert.match(main.text, /https:\/\/tasks\.example\.com\/w\/main\/issue\/TSK-/);

      const other = await get(acmePath!);
      assert.equal(other.status, 200);
      assert.ok(other.text.includes(`Acme due ${stamp}`) && !other.text.includes('Main due'));
      assert.ok(other.text.includes(`https://tasks.example.com/w/${slug}/issue/TSK-`));
      assert.ok(other.text.includes('X-WR-CALNAME:Task App: Acme'));
    });

    await t.test(
      'the address from before there were several still opens the first one',
      async () => {
        const old = createHmac('sha256', 's'.repeat(48))
          .update('calendar-feed')
          .digest('base64url');
        assert.equal(mainPath, `/calendar.ics?token=${old}`);
        assert.equal((await get(`/calendar.ics?workspace=main&token=${old}`)).status, 200);
      },
    );

    await t.test('one workspace’s token doesn’t open another, nor does no token', async () => {
      const [mainToken, acmeToken] = [tokenIn(mainPath!), tokenIn(acmePath!)];
      assert.notEqual(mainToken, acmeToken);
      for (const path of [
        `/calendar.ics?workspace=${slug}&token=${mainToken}`,
        `/calendar.ics?token=${acmeToken}`,
        `/calendar.ics?workspace=main&token=${acmeToken}`,
        `/calendar.ics?workspace=${slug}`,
        `/calendar.ics?workspace=no-such-workspace&token=${acmeToken}`,
        `/calendar.ics?workspace=&token=${mainToken}`,
        '/calendar.ics',
      ]) {
        assert.deepEqual(await get(path), { status: 404, text: 'Not found' }, path);
      }
    });

    await t.test('CALENDAR_TOKEN is the first workspace’s only', async () => {
      env.CALENDAR_TOKEN = 'chosen-by-hand';
      try {
        assert.equal((await calendarFeed(main)).path, '/calendar.ics?token=chosen-by-hand');
        assert.equal((await get('/calendar.ics?token=chosen-by-hand')).status, 200);
        assert.equal((await get(mainPath!)).status, 404, 'replaced, which is how it is revoked');
        const crossed = `/calendar.ics?workspace=${slug}&token=chosen-by-hand`;
        assert.equal((await get(crossed)).status, 404);
        assert.equal((await get(acmePath!)).status, 200, 'unchanged');
      } finally {
        env.CALENDAR_TOKEN = undefined;
      }
    });

    await t.test('a feed ends with the server owner’s access', async () => {
      await db
        .update(schema.memberships)
        .set({ role: 'member', deactivatedAt: new Date() })
        .where(
          and(
            eq(schema.memberships.workspaceId, acme.workspaceId),
            eq(schema.memberships.userId, owner.id),
          ),
        );
      assert.equal((await get(acmePath!)).status, 404);
      assert.equal((await get(mainPath!)).status, 200);
    });

    await pool.end();
  },
);
