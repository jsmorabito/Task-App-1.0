import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from 'pg';

// Opt-in, like the other *.db.test.ts files: TEST_DATABASE_URL must name a test/scratch database. This
// one makes a database of its own beside it, since it has to stop halfway through the migrations.
//
// 0036_personal_state gave each person an inbox, which also shows what colleagues do by hand. An owner's
// inbox from before must come out of it the same.
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && /test|scratch/i.test(new URL(url).pathname);

test(
  'migration 0036: the owner’s inbox stays as it was',
  { skip: !safe && 'set TEST_DATABASE_URL to a test/scratch database' },
  async () => {
    const name = `scratch_0036_${Date.now().toString(36)}`;
    const own = new URL(url!);
    own.pathname = `/${name}`;
    const admin = new Client({ connectionString: url });
    await admin.connect();
    await admin.query(`create database ${name}`);
    process.env.DATABASE_URL = own.href; // read when `db` is first imported, below
    const { db, pool, schema } = await import('./index');
    const folder = await mkdtemp(join(tmpdir(), 'migrations-'));
    try {
      const { sql } = await import('drizzle-orm');
      const { migrate } = await import('drizzle-orm/node-postgres/migrator');
      const { runMigrations } = await import('./migrate');
      const { listInbox } = await import('../services/inbox');

      // Up to 0035.
      await cp(fileURLToPath(new URL('./migrations', import.meta.url)), folder, {
        recursive: true,
      });
      const journalPath = join(folder, 'meta/_journal.json');
      const journal = JSON.parse(await readFile(journalPath, 'utf8'));
      journal.entries = journal.entries.filter((e: { idx: number }) => e.idx < 36);
      await writeFile(journalPath, JSON.stringify(journal));
      await migrate(db, { migrationsFolder: folder });

      // Plain SQL: the schema has columns that later migrations add.
      const { rows: created } = await db.execute<{ id: string }>(
        sql`insert into workspaces (slug, name) values ('acme', 'Acme') returning id`,
      );
      const workspaceId = created[0]!.id;
      const person = async (who: string, role: 'owner' | 'member') => {
        const [user] = await db
          .insert(schema.users)
          .values({ email: `${who}@example.com` })
          .returning();
        const ids = { workspaceId, userId: user!.id };
        await db.insert(schema.memberships).values({ ...ids, role });
        await db.insert(schema.assignees).values({ ...ids, kind: 'person', name: who });
        return ids;
      };
      const ana = await person('Ana', 'owner');
      const sam = await person('Sam', 'member');
      const [team] = await db
        .insert(schema.teams)
        .values({ workspaceId, key: 'ACM', name: 'Acme' })
        .returning();
      const [state] = await db
        .insert(schema.workflowStates)
        .values({ teamId: team!.id, name: 'Todo', type: 'unstarted', position: 0 })
        .returning();

      const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);
      let number = 0;
      type Seed = { claude?: number; sam?: number; read?: number; archived?: number };
      /** An issue with a comment by Claude and one by Sam, and the owner's marks, so many days ago. */
      const issue = async (title: string, { claude, sam: his, read, archived }: Seed) => {
        const [row] = await db
          .insert(schema.issues)
          .values({ workspaceId, teamId: team!.id, stateId: state!.id, number: ++number, title })
          .returning({ id: schema.issues.id });
        const issueId = row!.id;
        const say = (source: string, userId: string, days: number) =>
          db
            .insert(schema.comments)
            .values({ issueId, body: 'x', source, userId, createdAt: daysAgo(days) });
        if (claude) await say('mcp', ana.userId, claude);
        if (his) await say('user', sam.userId, his);
        const at = (days?: number) => (days ? daysAgo(days).toISOString() : null);
        if (read || archived) {
          await db.execute(
            sql`insert into inbox_state (issue_id, read_at, archived_at) values (${issueId}, ${at(read)}, ${at(archived)})`,
          );
        }
        return issueId;
      };
      const quiet = await issue('only Sam', { sam: 5 });
      await issue('archived, then Sam', { claude: 9, sam: 5, read: 8, archived: 8 });
      await issue('read, then Sam', { claude: 9, sam: 5, read: 8 });
      await issue('unread, then Sam', { claude: 9, sam: 5 });
      await issue('unread', { claude: 9 });
      await issue('archived, then Claude', { claude: 5, sam: 6, read: 8, archived: 8 });

      await runMigrations();

      const shown = async () =>
        (await listInbox(ana)).map((r) => [r.issue.title, r.unread]).toSorted();
      const before = [
        ['archived, then Claude', true],
        ['read, then Sam', false],
        ['unread', true],
        ['unread, then Sam', true],
      ].toSorted();
      assert.deepEqual(await shown(), before);
      assert.deepEqual(await listInbox(sam), []);

      // What Sam does from now on is news.
      await db
        .insert(schema.comments)
        .values({ issueId: quiet, body: 'New', source: 'user', userId: sam.userId });
      assert.deepEqual(await shown(), [...before, ['only Sam', true]].toSorted());
    } finally {
      await rm(folder, { recursive: true, force: true });
      await pool.end();
      await admin.query(`drop database if exists ${name} with (force)`);
      await admin.end();
    }
  },
);
