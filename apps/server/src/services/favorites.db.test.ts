import assert from 'node:assert/strict';
import { test } from 'node:test';
import { USER } from '../test-actors';

// Opt-in, like project-activity.db.test.ts: TEST_DATABASE_URL must name a test/scratch database.
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && /test|scratch/i.test(new URL(url).pathname);

test(
  'favorites: folders hold favorites; deleting one keeps them in its place',
  { skip: !safe && 'set TEST_DATABASE_URL to a test/scratch database' },
  async () => {
    process.env.DATABASE_URL = url; // read when `db` is first imported, below
    const { runMigrations } = await import('../db/migrate');
    const { db, schema, pool } = await import('../db');
    const { inArray } = await import('drizzle-orm');
    const issues = await import('./issues');
    const fav = await import('./favorites');
    const { ensureDefaultTeam } = await import('./teams');

    await runMigrations();
    await ensureDefaultTeam();
    // Start from an empty favorites list (it's a scratch database).
    await db.delete(schema.favorites);
    await db.delete(schema.favoriteFolders);
    const made = await Promise.all(
      ['a', 'b', 'c'].map((title) => issues.createIssue({ title }, USER)),
    );
    const [a, b, c] = made;
    const top = async () => {
      const { folders, favorites } = await fav.listFavorites();
      const name = (id: string) => made.find((i) => i.id === id)!.title;
      return [
        ...folders.map((f) => ({ order: f.sortOrder, label: `[${f.name}]` })),
        ...favorites
          .filter((f) => !f.folderId)
          .map((f) => ({ order: f.sortOrder, label: name(f.targetId) })),
      ]
        .sort((x, y) => x.order - y.order)
        .map((x) => x.label);
    };
    const inFolder = async (folderId: string) =>
      (await fav.listFavorites()).favorites
        .filter((f) => f.folderId === folderId)
        .map((f) => made.find((i) => i.id === f.targetId)!.title);
    const favId = async (issueId: string) =>
      (await fav.listFavorites()).favorites.find((f) => f.targetId === issueId)!.id;

    try {
      await fav.addFavorite({ kind: 'issue', id: a!.identifier });
      const folder = await fav.createFolder('Work');
      await fav.addFavorite({ kind: 'issue', id: b!.id });
      await fav.addFavorite({ kind: 'issue', id: c!.id });
      await fav.addFavorite({ kind: 'issue', id: c!.id }); // again: a no-op
      assert.deepEqual(await top(), ['a', '[Work]', 'b', 'c']);

      // Move into the folder (last there), then arrange the whole list as a drag would.
      await fav.moveFavorite(await favId(b!.id), folder.id);
      await fav.moveFavorite(await favId(c!.id), folder.id);
      assert.deepEqual(await inFolder(folder.id), ['b', 'c']);
      await fav.arrangeFavorites([
        { type: 'folder', id: folder.id, children: [await favId(c!.id), await favId(b!.id)] },
        { type: 'favorite', id: await favId(a!.id) },
      ]);
      assert.deepEqual(await top(), ['[Work]', 'a']);
      assert.deepEqual(await inFolder(folder.id), ['c', 'b']);

      // Deleting the folder puts its favorites where it was, in its order.
      await fav.renameFolder(folder.id, 'Later');
      await fav.deleteFolder(folder.id);
      assert.deepEqual(await top(), ['c', 'b', 'a']);
      await assert.rejects(() => fav.deleteFolder(folder.id), /No such folder/);
      const aId = await favId(a!.id);
      await assert.rejects(() => fav.moveFavorite(aId, folder.id), /No such folder/);
    } finally {
      await db.delete(schema.issues).where(
        inArray(
          schema.issues.id,
          made.map((i) => i.id),
        ),
      );
      await pool.end();
    }
  },
);
