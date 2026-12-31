import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { USER, via } from '../test-actors';

// Opt-in, like project-activity.db.test.ts: TEST_DATABASE_URL must name a test/scratch database.
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && /test|scratch/i.test(new URL(url).pathname);

test(
  'issue links: page preview, dedupe, history',
  { skip: !safe && 'set TEST_DATABASE_URL to a test/scratch database' },
  async () => {
    process.env.DATABASE_URL = url; // read when `db` is first imported, below
    const { runMigrations } = await import('../db/migrate');
    const { db, schema, pool } = await import('../db');
    const { eq } = await import('drizzle-orm');
    const issues = await import('./issues');
    const links = await import('./issue-resources');
    const { ensureDefaultTeam } = await import('./teams');

    // A page to preview, on a local port.
    const server = createServer((_req, res) => {
      res.setHeader('content-type', 'text/html; charset=utf-8');
      res.end(
        '<html><head><title>Community</title><meta name="description" content="Plugins"></head>',
      );
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const page = `http://localhost:${(server.address() as AddressInfo).port}/community`;

    await runMigrations();
    await ensureDefaultTeam(USER);
    const issue = await issues.createIssue({ title: 'links' }, USER);
    // Private addresses get no preview by default (SSRF guard); the link is still saved.
    const guarded = await links.addIssueResource({ ref: issue.id, url: `${page}?guarded` }, USER);
    assert.equal(guarded.title, null);
    await links.removeIssueResource(guarded.id, USER);
    // The page below is on localhost, so lift the guard for the rest.
    process.env.LINK_PREVIEW_ALLOW_PRIVATE = '1';
    const history = async () =>
      (await issues.getIssue(issue.id, USER)).history.filter((h) => h.field === 'link');
    try {
      await assert.rejects(
        () => links.addIssueResource({ ref: issue.id, url: 'nope' }, USER),
        /link/,
      );

      // The page's title and description; its icon falls back to /favicon.ico.
      const added = await links.addIssueResource({ ref: issue.identifier, url: page }, via('mcp'));
      assert.equal(added.title, 'Community');
      assert.equal(added.description, 'Plugins');
      assert.equal(added.iconUrl, new URL('/favicon.ico', page).href);
      assert.deepEqual(
        (await issues.getIssue(issue.id, USER)).resources.map((r) => r.id),
        [added.id],
      );
      const [linked] = await history();
      assert.deepEqual(linked?.to, { url: page, title: 'Community', iconUrl: added.iconUrl });
      assert.equal(linked?.source, 'mcp');

      // Adding it again returns the same link; a typed title renames it. No new history.
      const again = await links.addIssueResource({ ref: issue.id, url: page, title: 'Mine' }, USER);
      assert.equal(again.id, added.id);
      assert.equal(again.title, 'Mine');
      assert.equal((await history()).length, 1);

      // An unreachable page still links, with no preview.
      const dead = await links.addIssueResource(
        { ref: issue.id, url: 'http://localhost:9/x' },
        USER,
      );
      assert.equal(dead.title, null);

      // Removing one just added (same source) erases both entries; otherwise it's recorded.
      await links.removeIssueResource(dead.id, USER);
      assert.equal((await history()).length, 1);
      await links.removeIssueResource(added.id, USER);
      const entries = await history();
      assert.equal(entries.length, 2);
      assert.deepEqual(entries[1]?.from, { url: page, title: 'Mine', iconUrl: added.iconUrl });
      assert.equal(entries[1]?.to, null);
      assert.deepEqual((await issues.getIssue(issue.id, USER)).resources, []);

      // A trashed issue's links can't change.
      const kept = await links.addIssueResource({ ref: issue.id, url: page }, USER);
      await issues.deleteIssue(issue.id, USER);
      await assert.rejects(() => links.removeIssueResource(kept.id, USER), /trash/);
      await assert.rejects(
        () => links.addIssueResource({ ref: issue.id, url: page }, USER),
        /trash/,
      );
    } finally {
      delete process.env.LINK_PREVIEW_ALLOW_PRIVATE;
      server.close();
      await db.delete(schema.issues).where(eq(schema.issues.id, issue.id));
      await pool.end();
    }
  },
);
