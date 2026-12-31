import assert from 'node:assert/strict';
import { test } from 'node:test';
import { owner } from '../test-actors';

// Opt-in, like project-activity.db.test.ts: TEST_DATABASE_URL must name a test/scratch database.
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && /test|scratch/i.test(new URL(url).pathname);

test(
  'reminders: one pending per issue, due ones land in the inbox',
  { skip: !safe && 'set TEST_DATABASE_URL to a test/scratch database' },
  async () => {
    process.env.DATABASE_URL = url; // read when `db` is first imported, below
    const { runMigrations } = await import('../db/migrate');
    const { db, schema, pool } = await import('../db');
    const { eq } = await import('drizzle-orm');
    const issues = await import('./issues');
    const { setReminder, clearReminder } = await import('./reminders');
    const { listInbox, archiveInbox, markInboxRead, unarchiveInbox } = await import('./inbox');
    const { ensureDefaultTeam } = await import('./teams');

    await runMigrations();
    const USER = await owner();
    await ensureDefaultTeam(USER);
    const issue = await issues.createIssue({ title: 'remind me' }, USER);
    const inInbox = async () => (await listInbox(USER)).find((r) => r.issue.id === issue.id);
    const hour = 3_600_000;
    try {
      // The owner's own issue isn't in the inbox; a pending reminder doesn't put it there.
      await assert.rejects(
        () => setReminder(issue.id, new Date(Date.now() - 1000), USER),
        /future/,
      );
      const first = await setReminder(issue.identifier, new Date(Date.now() + hour), USER);
      assert.equal((await issues.getIssue(issue.id, USER)).reminder?.id, first.id);
      assert.equal(await inInbox(), undefined);

      // Setting another replaces it; clearing removes it.
      const later = new Date(Date.now() + 2 * hour);
      const second = await setReminder(issue.id, later, await owner('mcp'));
      const pending = (await issues.getIssue(issue.id, USER)).reminder;
      assert.equal(pending?.id, second.id);
      assert.equal(pending?.remindAt.getTime(), later.getTime());
      assert.equal(pending?.source, 'mcp');
      await clearReminder(issue.id, USER);
      assert.equal((await issues.getIssue(issue.id, USER)).reminder, null);

      // Come due (backdated, as if time passed): in the inbox, unread, no longer pending.
      const due = await setReminder(issue.id, new Date(Date.now() + hour), USER);
      await db
        .update(schema.issueReminders)
        .set({ remindAt: new Date(Date.now() - 1000) })
        .where(eq(schema.issueReminders.id, due.id));
      assert.equal((await issues.getIssue(issue.id, USER)).reminder, null);
      const item = await inInbox();
      assert.equal(item?.latest.kind, 'reminder');
      assert.equal(item?.unread, true);

      // Clearing only cancels pending ones; the event that came due stays.
      await clearReminder(issue.id, USER);
      assert.equal((await inInbox())?.latest.kind, 'reminder');

      // Read / archive work like any other inbox event.
      await markInboxRead([issue.id], USER);
      assert.equal((await inInbox())?.unread, false);
      await archiveInbox([issue.id], USER);
      assert.equal(await inInbox(), undefined);

      // A trashed issue's reminder doesn't show.
      await unarchiveInbox([issue.id], USER);
      assert.equal((await inInbox())?.latest.kind, 'reminder');
      await issues.deleteIssue(issue.id, USER);
      assert.equal(await inInbox(), undefined);
    } finally {
      await db.delete(schema.issues).where(eq(schema.issues.id, issue.id));
      await pool.end();
    }
  },
);
