import assert from 'node:assert/strict';
import { test } from 'node:test';
import { owner } from './test-actors';

// Opt-in, like the other *.db.test.ts files: TEST_DATABASE_URL must name a test/scratch database.
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && /test|scratch/i.test(new URL(url).pathname);

test(
  'checklist tools: add, reword, check off, list and delete; a repeated add is one item',
  { skip: !safe && 'set TEST_DATABASE_URL to a test/scratch database' },
  async () => {
    process.env.DATABASE_URL = url; // read when `db` is first imported, below
    const { runMigrations } = await import('./db/migrate');
    const { TOOLS } = await import('./tools');
    const { addChecklistItem, listChecklist } = await import('./services/checklist');
    await runMigrations();
    const USER = await owner();
    const run = async (name: string, args: Record<string, unknown> = {}) =>
      TOOLS.find((t) => t.name === name)!.run(args, await owner('mcp'));

    const item = (await run('add_checklist_item', { text: 'Buy milk' })) as { id: string };
    await addChecklistItem({ id: item.id, text: 'Buy milk' }, USER);
    await run('set_checklist_item_done', { id: item.id, done: true });

    const mine = (await listChecklist(USER)).filter((i) => i.id === item.id);
    assert.equal(mine.length, 1);
    assert.equal(mine[0]!.done, true);

    await run('update_checklist_item', { id: item.id, text: 'Buy oat milk' });
    const reworded = (await listChecklist(USER)).find((i) => i.id === item.id)!;
    assert.equal(reworded.text, 'Buy oat milk');
    assert.equal(reworded.done, true);

    await run('delete_checklist_item', { id: item.id });
    assert.ok(!(await listChecklist(USER)).some((i) => i.id === item.id));
    // Deleting twice is fine, so a retry doesn't fail; changing what's gone is an error.
    await run('delete_checklist_item', { id: item.id });
    await assert.rejects(run('update_checklist_item', { id: item.id, text: 'x' }));
    await assert.rejects(run('set_checklist_item_done', { id: item.id, done: false }));
  },
);
