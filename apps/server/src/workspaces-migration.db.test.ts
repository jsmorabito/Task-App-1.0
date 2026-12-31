import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { Client } from 'pg';

// Opt-in, like the other *.db.test.ts files: TEST_DATABASE_URL must name a test/scratch database.
//
// Migration 0034 on a database with people in it, and then the statements of the version before it:
// that one still serves while this one starts, and is what a rollback starts. In a database of its
// own, since the others are already migrated. Goes away with what it covers (multiple-workspaces 3.0).
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && /test|scratch/i.test(new URL(url).pathname);
const FIRST = '00000000-0000-4000-8000-000000000001';

test(
  'migration 0034: the previous version keeps working on the new schema',
  { skip: !safe && 'set TEST_DATABASE_URL to a test/scratch database' },
  async (t) => {
    const own = new URL(url!);
    const name = `${own.pathname.slice(1)}_migration`;
    own.pathname = `/${name}`;
    const admin = new Client({ connectionString: url });
    await admin.connect();
    await admin.query(`drop database if exists "${name}"`);
    await admin.query(`create database "${name}"`);
    const db = new Client({ connectionString: own.href });
    await db.connect();
    const one = async (text: string, values: unknown[] = []) =>
      (await db.query(text, values)).rows[0];

    try {
      const dir = new URL('./db/migrations/', import.meta.url);
      const journal = JSON.parse(await readFile(new URL('meta/_journal.json', dir), 'utf8')) as {
        entries: { tag: string }[];
      };
      const tags = journal.entries.map((e) => e.tag);
      const at = tags.indexOf('0034_workspaces');
      const apply = async (tag: string) => {
        const file = await readFile(new URL(`${tag}.sql`, dir), 'utf8');
        await db.query('begin');
        for (const statement of file.split('--> statement-breakpoint')) await db.query(statement);
        await db.query('commit');
      };
      for (const tag of tags.slice(0, at)) await apply(tag);

      const addUser = async (email: string, role: string) =>
        (await one('insert into users (email, role) values ($1, $2) returning id', [email, role]))
          .id as string;
      const admin1 = await addUser('admin@example.com', 'admin');
      const removed = await addUser('removed@example.com', 'member');
      await db.query('update users set deactivated_at = now() where id = $1', [removed]);
      await db.query(
        `insert into account_links (kind, token_hash, email, role, created_by, expires_at)
         values ('invite', 'before', 'i@example.com', 'member', $1, now())`,
        [admin1],
      );
      await apply('0034_workspaces');

      const membership = (id: string) =>
        one(
          `select role, deactivated_at is not null as removed from memberships
            where user_id = $1 and workspace_id = $2`,
          [id, FIRST],
        );
      const legacy = (id: string) =>
        one('select role, deactivated_at is not null as removed from users where id = $1', [id]);

      await t.test('people keep their role and access, for both versions', async () => {
        for (const [id, role, gone] of [
          [admin1, 'admin', false],
          [removed, 'member', true],
        ] as const) {
          assert.deepEqual(await membership(id), { role, removed: gone });
          assert.deepEqual(await legacy(id), { role, removed: gone });
        }
        const { n } = await one(
          'select count(*)::int as n from users where suspended_at is not null',
        );
        assert.equal(n, 0, 'nobody is suspended everywhere');
      });

      await t.test('its inserts land in the first workspace', async () => {
        const team = await one(
          `insert into teams (key, name) values ('OLD', 'Old') returning id, workspace_id`,
        );
        const state = await one(
          `insert into workflow_states (team_id, name, type, position)
           values ($1, 'Backlog', 'backlog', 1) returning id`,
          [team.id],
        );
        const issue = await one(
          `insert into issues (team_id, number, title, state_id) values ($1, 1, 'Webhook', $2)
           returning workspace_id`,
          [team.id, state.id],
        );
        const link = await one(
          `insert into account_links (kind, token_hash, email, role, created_by, expires_at)
           values ('invite', 'after', 'j@example.com', 'member', $1, now()) returning workspace_id`,
          [admin1],
        );
        assert.deepEqual(
          [team, issue, link].map((r) => r.workspace_id),
          [FIRST, FIRST, FIRST],
        );
        const { rows } = await db.query(
          `select table_name from information_schema.columns
            where column_name = 'workspace_id' and column_default is null and is_nullable = 'NO'
              and table_schema = 'public'`,
        );
        assert.deepEqual(
          rows,
          [{ table_name: 'memberships' }],
          'every other table has the default',
        );
      });

      await t.test('its connector state still saves over itself', async () => {
        for (const cursor of ['a', 'b'])
          await db.query(
            `insert into connector_state (connector_id, cursor) values ('obsidian', $1)
             on conflict (connector_id) do update set cursor = excluded.cursor`,
            [cursor],
          );
        assert.equal((await one('select cursor from connector_state')).cursor, 'b');
      });

      await t.test('people it adds, changes or removes are so in this version', async () => {
        const id = await addUser('joined@example.com', 'member');
        assert.deepEqual(await membership(id), { role: 'member', removed: false });
        await db.query(`update users set role = 'admin' where id = $1`, [id]);
        assert.deepEqual(await membership(id), { role: 'admin', removed: false });
        await db.query('update users set deactivated_at = now() where id = $1', [id]);
        assert.deepEqual(await membership(id), { role: 'admin', removed: true });
      });

      await t.test('people this version adds, changes or removes are so in it', async () => {
        const { id } = await one(
          `insert into users (email) values ('new@example.com') returning id`,
        );
        assert.equal(await membership(id), undefined, 'an account alone is in no workspace');
        await db.query(
          `insert into memberships (workspace_id, user_id, role) values ($1, $2, 'member')`,
          [FIRST, id],
        );
        assert.deepEqual(await legacy(id), { role: 'member', removed: false });
        await db.query(
          `update memberships set role = 'admin', deactivated_at = now() where user_id = $1`,
          [id],
        );
        assert.deepEqual(await legacy(id), { role: 'admin', removed: true });
      });
    } finally {
      await db.end();
      await admin.query(`drop database if exists "${name}"`);
      await admin.end();
    }
  },
);
