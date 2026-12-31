import assert from 'node:assert/strict';
import { test } from 'node:test';
import { USER } from '../test-actors';

// Opt-in, like project-activity.db.test.ts: TEST_DATABASE_URL must name a test/scratch database.
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && /test|scratch/i.test(new URL(url).pathname);

test(
  'unused images: deleted a day after the last text let go of them, never while one is used',
  { skip: !safe && 'set TEST_DATABASE_URL to a test/scratch database' },
  async (t) => {
    process.env.DATABASE_URL = url; // read when `db` is first imported, below
    const { runMigrations } = await import('../db/migrate');
    const { db, schema, pool } = await import('../db');
    const { eq } = await import('drizzle-orm');
    const { createImage, deleteUnusedImagesEverywhere, IMAGE_TEXTS } = await import('./images');
    const issues = await import('./issues');
    const { createProject } = await import('./projects');
    const { createMilestone } = await import('./milestones');
    const { createInitiative } = await import('./initiatives');
    const { createRecurringIssue } = await import('./recurring-issues');
    const { addProjectComment, postProjectUpdate } = await import('./project-activity');
    const { ensureDefaultTeam } = await import('./teams');
    await runMigrations();
    await ensureDefaultTeam(USER);
    t.after(() => pool.end());

    const png = Buffer.from('\x89PNG\r\n\x1a\nrest', 'latin1');
    const add = async () => (await createImage(png, USER)).id;
    const ref = (id: string) => `before\n![shot](/files/${id})\nafter`;
    const exists = async (id: string) =>
      (
        await db
          .select({ id: schema.issueImages.id })
          .from(schema.issueImages)
          .where(eq(schema.issueImages.id, id))
      ).length === 1;
    const start = Date.now();
    /** The cleanup, `hours` after the test began. */
    const clean = (hours: number) =>
      deleteUnusedImagesEverywhere(new Date(start + hours * 3_600_000));

    await t.test('one that nothing uses goes after a day, not before', async () => {
      const id = await add();
      await clean(0);
      await clean(23);
      assert.ok(await exists(id));
      assert.ok((await clean(25)) >= 1);
      assert.ok(!(await exists(id)));
    });

    await t.test('every kind of text keeps its image', async () => {
      const ids = await Promise.all(IMAGE_TEXTS.map(add));
      const [issue, comment, recurring, project, note, update, milestone, initiative] = ids.map(
        ref,
      ) as [string, string, string, string, string, string, string, string];
      const made = await issues.createIssue({ title: 'images', description: issue }, USER);
      await issues.addComment(
        made.id,
        comment.toUpperCase().replaceAll('/FILES/', '/files/'),
        USER,
      );
      await createRecurringIssue(
        {
          title: 'images',
          description: recurring,
          firstDueDate: '2099-01-01',
          intervalCount: 1,
          intervalUnit: 'week',
        },
        USER,
      );
      const { id: projectId } = await createProject({ name: 'images', description: project }, USER);
      await addProjectComment({ projectId, body: note }, USER);
      await postProjectUpdate({ projectId, health: 'on_track', body: update }, USER);
      await createMilestone({ projectId, name: 'images', description: milestone }, USER);
      await createInitiative({ name: 'images', description: initiative }, USER);
      await clean(0);
      await clean(100);
      for (const [i, id] of ids.entries()) {
        assert.ok(await exists(id), `${IMAGE_TEXTS[i]!.name} of text ${i}`);
      }
    });

    await t.test('two images in one text both count', async () => {
      const [a, b] = [await add(), await add()];
      await issues.createIssue({ title: 'two', description: `${ref(a)}\n${ref(b)}` }, USER);
      await clean(0);
      await clean(100);
      assert.ok((await exists(a)) && (await exists(b)));
    });

    await t.test('one moved to another issue stays, and its day starts over', async () => {
      const id = await add();
      const from = await issues.createIssue({ title: 'from', description: ref(id) }, USER);
      const to = await issues.createIssue({ title: 'to' }, USER);
      await clean(100);
      // Cut, and a cleanup runs before it is pasted: an old image isn't deleted for its age.
      await issues.updateIssue(from.id, { description: 'cut' }, USER);
      await clean(200);
      assert.ok(await exists(id));
      await issues.updateIssue(to.id, { description: ref(id) }, USER);
      await clean(300);
      assert.ok(await exists(id));
      await issues.updateIssue(to.id, { description: null }, USER);
      await clean(400);
      await clean(423);
      assert.ok(await exists(id));
      await clean(425);
      assert.ok(!(await exists(id)));
    });

    await t.test('the trash keeps images; deleting for good lets go of them', async () => {
      const [own, shared] = [await add(), await add()];
      const issue = await issues.createIssue(
        { title: 'trashed', description: `${ref(own)}\n${ref(shared)}` },
        USER,
      );
      await issues.createIssue({ title: 'copy', description: ref(shared) }, USER);
      await issues.deleteIssue(issue.id, USER);
      await clean(500);
      await clean(600);
      assert.ok(await exists(own));
      await issues.purgeIssue(issue.id, USER);
      await clean(700);
      await clean(725);
      assert.ok(!(await exists(own)));
      assert.ok(await exists(shared));
    });
  },
);
