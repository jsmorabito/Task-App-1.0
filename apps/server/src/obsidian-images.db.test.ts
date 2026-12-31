import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { crc32, deflateSync } from 'node:zlib';

// Opt-in, like the other *.db.test.ts files: TEST_DATABASE_URL must name a test/scratch database.
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && /test|scratch/i.test(new URL(url).pathname);

/** A gray pixel; each shade is another file. */
function png(shade: number): Buffer {
  const chunk = (name: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(name), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]),
    chunk('IHDR', Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 0, 0, 0, 0])),
    chunk('IDAT', deflateSync(Buffer.from([0, shade]))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

test(
  'Obsidian: images show in notes, and images in notes show in issues',
  { skip: !safe && 'set TEST_DATABASE_URL to a test/scratch database' },
  async (t) => {
    process.env.DATABASE_URL = url; // read when `db` is first imported, below
    const { runMigrations } = await import('./db/migrate');
    const { db, pool, schema } = await import('./db');
    const { and, eq } = await import('drizzle-orm');
    const runtime = await import('./services/connector-runtime');
    const { getConnector } = await import('@task-app/connectors');
    const { createImage, readImage } = await import('./services/images');
    const { createIssue, getIssue, updateIssue } = await import('./services/issues');
    const { ensureDefaultTeam } = await import('./services/teams');
    const { FIRST_WORKSPACE } = await import('./services/scope');
    const { serverOwner, serverOwnerWorkspace } = await import('./services/users');
    const { createWorkspace } = await import('./services/workspaces');

    await runMigrations();
    await ensureDefaultTeam(FIRST_WORKSPACE);
    // A workspace of its own, so other tests' issues aren't in the vault.
    const slug = `pics-${Date.now().toString(36)}`;
    const user = await serverOwner();
    await createWorkspace(user.id, { name: 'Pics', slug, teamKey: 'PIC' });
    const scope = (await serverOwnerWorkspace({ slug }))!;
    const me = { workspaceId: scope.workspaceId, source: 'user', userId: user.id };

    const vault = await mkdtemp(join(tmpdir(), 'task-app-images-'));
    await mkdir(join(vault, '.obsidian'));
    const put = async (path: string, data: string | Buffer) => {
      await mkdir(dirname(join(vault, path)), { recursive: true });
      await writeFile(join(vault, path), data);
    };
    const read = (path: string) => readFile(join(vault, path), 'utf8');
    const noteOf = async (identifier: string) => {
      const names = await readdir(join(vault, 'Tasks'));
      const name = names.find((n) => n.startsWith(`${identifier} `) && n.endsWith('.md'));
      return name && `Tasks/${name}`;
    };
    const textOf = async (id: string) => (await getIssue(id, me)).description ?? '';
    const titled = async (title: string) => {
      const { issues } = schema;
      const [row] = await db
        .select()
        .from(issues)
        .where(and(eq(issues.workspaceId, scope.workspaceId), eq(issues.title, title)));
      return row;
    };
    const imageCount = () =>
      db.$count(schema.issueImages, eq(schema.issueImages.workspaceId, scope.workspaceId));
    const until = async (what: string, done: () => Promise<boolean>) => {
      for (let i = 0; i < 300; i++) {
        if (await done()) return;
        await new Promise((r) => setTimeout(r, 25));
      }
      assert.fail(`never happened: ${what}`);
    };
    const sync = () => runtime.pullConnector(getConnector('obsidian')!, scope);
    /** Every file of the vault with when it was written. */
    const files = async () => {
      const names = await readdir(vault, { recursive: true });
      return Promise.all(names.sort().map(async (n) => [n, (await stat(join(vault, n))).mtimeMs]));
    };
    const start = async () => {
      Object.assign(process.env, {
        OBSIDIAN_VAULT_PATH: vault,
        OBSIDIAN_FOLDER: '',
        OBSIDIAN_WORKSPACE: slug,
      });
      await runtime.startConnectors();
    };

    try {
      const { id: door } = await createImage(png(1), me);
      const issue = await createIssue(
        { title: 'Door', description: `See ![The door](/files/${door})` },
        me,
      );
      await start();
      assert.equal(runtime.connectorStatus(getConnector('obsidian')!, scope).state, 'active');
      const copy = `${issue.identifier} ${door.slice(0, 8)}.png`;
      const copyPath = `Tasks/attachments/${copy}`;

      await t.test('an issue’s image is a file the note embeds', async () => {
        const note = await read((await noteOf(issue.identifier))!);
        assert.ok(note.includes(`See ![[${copy}|The door]]`), note);
        assert.deepEqual(await readFile(join(vault, copyPath)), png(1));
      });

      await t.test('syncing again, also after a restart, writes and uploads nothing', async () => {
        const before = [
          await files(),
          await imageCount(),
          (await getIssue(issue.id, me)).updatedAt,
        ];
        await sync();
        await runtime.stopConnectors();
        await start();
        await sync();
        const after = [await files(), await imageCount(), (await getIssue(issue.id, me)).updatedAt];
        assert.deepEqual(after, before);
      });

      await t.test('an edit to the note keeps the image, without a second upload', async () => {
        const path = (await noteOf(issue.identifier))!;
        const count = await imageCount();
        await put(path, `${await read(path)}\nTyped in Obsidian\n`);
        await until('the edit', async () => (await textOf(issue.id)).includes('Typed in Obsidian'));
        assert.ok((await textOf(issue.id)).startsWith(`See ![The door](/files/${door})`));
        assert.equal(await imageCount(), count);
      });

      await t.test('a deleted copy leaves the issue alone and comes back', async () => {
        await rm(join(vault, copyPath));
        await updateIssue(issue.id, { priority: 2 }, me);
        await until('the file again', async () =>
          stat(join(vault, copyPath)).then(
            () => true,
            () => false,
          ),
        );
        assert.ok((await textOf(issue.id)).includes(`/files/${door}`));
      });

      let mine = '';
      await t.test(
        'an image embedded in a note is uploaded once and shown in the issue',
        async () => {
          const count = await imageCount();
          await put('Pictures/window.png', png(2));
          await put('Tasks/Window.md', 'Mine: ![[window.png|200]] and ![[Pictures/window.png]]');
          await until('the issue', async () => {
            const row = await titled('Window');
            mine = row?.id ?? '';
            return !!mine && !!(await noteOf((await getIssue(mine, me)).identifier));
          });
          const [, id] = /\/files\/([0-9a-f-]+)/.exec(await textOf(mine))!;
          assert.equal(await textOf(mine), `Mine: ![200](/files/${id}) and ![](/files/${id})`);
          assert.deepEqual((await readImage(id!, scope))?.bytes, png(2));
          assert.equal(await imageCount(), count + 1);
          await sync();
          assert.equal(await imageCount(), count + 1);
          // As the user wrote it, and no copy of a file that is in the vault already.
          const note = await read((await noteOf((await getIssue(mine, me)).identifier))!);
          assert.ok(note.includes('![[window.png|200]] and ![[Pictures/window.png]]'), note);
          assert.deepEqual(await readdir(join(vault, 'Tasks/attachments')), [copy]);
        },
      );

      await t.test('another image under the same name is another image', async () => {
        const old = /\/files\/([0-9a-f-]+)/.exec(await textOf(mine))![1]!;
        await put('Pictures/window.png', png(3));
        await sync();
        const text = await textOf(mine);
        const id = /\/files\/([0-9a-f-]+)/.exec(text)![1]!;
        assert.notEqual(id, old);
        assert.ok(!text.includes(old));
        assert.deepEqual((await readImage(id, scope))?.bytes, png(3));
      });

      await t.test(
        'an embed that can’t be uploaded stays text, and works once it can',
        async () => {
          await put('Pictures/fake.png', 'not an image');
          await put('Pictures/huge.png', Buffer.concat([png(7), Buffer.alloc(10 * 1024 * 1024)]));
          await put(
            'Tasks/Later.md',
            '![[missing.png]] ![[fake.png]] ![[huge.png]] ![[../../outside.png]]',
          );
          let later = '';
          await until('the issue', async () => {
            const row = await titled('Later');
            later = row?.id ?? '';
            return !!later && !!(await noteOf((await getIssue(later, me)).identifier));
          });
          const text = '![[missing.png]] ![[fake.png]] ![[huge.png]] ![[../../outside.png]]';
          assert.equal(await textOf(later), text);
          await put('Pictures/missing.png', png(4));
          await sync();
          assert.match(await textOf(later), /^!\[\]\(\/files\/[0-9a-f-]+\) !\[\[fake\.png\]\]/);
        },
      );

      const imported = async (title: string) => {
        let id = '';
        await until(`the issue ${title}`, async () => {
          id = (await titled(title))?.id ?? '';
          return !!id && !!(await noteOf((await getIssue(id, me)).identifier));
        });
        return id;
      };

      await t.test('a deleted file leaves every way it was embedded in the issue', async () => {
        await put('Pictures/gone.png', png(20));
        await put(
          'Tasks/Gone.md',
          '![[gone.png]] ![[Pictures/gone.png]] ![[../Pictures/gone.png]]',
        );
        const id = await imported('Gone');
        const text = await textOf(id);
        assert.equal(text.match(/\/files\//g)?.length, 3);
        await rm(join(vault, 'Pictures/gone.png'));
        await sync();
        assert.equal(await textOf(id), text);
      });

      await t.test('two files with one name are two images, uploaded once each', async () => {
        const count = await imageCount();
        await put('Tasks/A/image.png', png(21));
        await put('Tasks/B/image.png', png(22));
        await put('Tasks/A/First.md', '![[image.png]]');
        await put('Tasks/B/Second.md', '![[image.png]]');
        const text = async () => {
          const [a, b] = [await titled('First'), await titled('Second')];
          return a && b ? [a.description, b.description] : null;
        };
        await until('both issues', async () => !!(await text()));
        await sync();
        const before = await text();
        for (const [i, shade] of [21, 22].entries()) {
          const id = /\/files\/([0-9a-f-]+)/.exec(before![i]!)![1]!;
          assert.deepEqual((await readImage(id, scope))?.bytes, png(shade));
        }
        await sync();
        await sync();
        assert.deepEqual(await text(), before);
        assert.equal(await imageCount(), count + 2);
      });

      await t.test(
        'a file that can’t be read holds up neither the text nor the image',
        async () => {
          await put('Pictures/locked.png', png(23));
          await put('Tasks/Locked.md', '![[locked.png]]');
          const id = await imported('Locked');
          const image = await textOf(id);
          const note = (await noteOf((await getIssue(id, me)).identifier))!;
          await mkdir(join(vault, 'Closed'));
          await chmod(join(vault, 'Closed'), 0);
          await chmod(join(vault, 'Pictures/locked.png'), 0);
          await put(note, `${await read(note)}\nStill typing ![[nowhere.png]]\n`);
          await until('the text', async () => (await textOf(id)).includes('Still typing'));
          assert.ok((await textOf(id)).startsWith(image));
          await chmod(join(vault, 'Closed'), 0o755);
          await chmod(join(vault, 'Pictures/locked.png'), 0o644);
          await put('Pictures/locked.png', png(23).subarray(0, 40));
          await sync();
          assert.ok((await textOf(id)).startsWith(image), 'a half-written file');
        },
      );

      await t.test(
        'an embed of the user’s that was in code is uploaded once it isn’t',
        async () => {
          await put('Pictures/typed.png', png(24));
          await put('Tasks/Typing.md', '```\ncode\n![[typed.png]]');
          const id = await imported('Typing');
          assert.ok((await textOf(id)).includes('![[typed.png]]'));
          const note = (await noteOf((await getIssue(id, me)).identifier))!;
          await put(note, (await read(note)).replace('code\n', 'code\n```\n'));
          await until('the image', async () => (await textOf(id)).includes('/files/'));
        },
      );

      await t.test('an embed that came in with the issue’s text uploads no file', async () => {
        await put('Private/passport.png', png(5));
        await put('.obsidian/hidden.png', png(6));
        const count = await imageCount();
        const bait = await createIssue(
          { title: 'Bait', description: 'x ![[passport.png]] `![[Private/passport.png]]`' },
          { workspaceId: scope.workspaceId, source: 'generic', userId: null },
        );
        await until('the note', async () => !!(await noteOf(bait.identifier)));
        const path = (await noteOf(bait.identifier))!;
        await put(
          path,
          `${(await read(path)).replaceAll('`', '')}\nMy own words ![[.obsidian/hidden.png]]\n`,
        );
        await until('the edit', async () => (await textOf(bait.id)).includes('My own words'));
        await sync();
        assert.ok(
          (await textOf(bait.id)).startsWith('x ![[passport.png]] ![[Private/passport.png]]'),
        );
        assert.equal(await imageCount(), count);
      });

      await t.test('deleting a note deletes neither the issue nor its image', async () => {
        await rm(join(vault, (await noteOf(issue.identifier))!));
        await sync();
        assert.equal(await noteOf(issue.identifier), undefined);
        assert.ok((await textOf(issue.id)).includes(`/files/${door}`));
        assert.deepEqual((await readImage(door, scope))?.bytes, png(1));
      });

      await t.test('deleting the issue leaves the image files', async () => {
        const { deleteIssue } = await import('./services/issues');
        await deleteIssue(mine, me);
        await until('the note in the trash', async () =>
          (await readdir(join(vault, '.trash')).catch(() => [])).some((n) => n.includes('Window')),
        );
        assert.deepEqual(await readFile(join(vault, 'Pictures/window.png')), png(3));
      });
    } finally {
      await runtime.stopConnectors();
      await rm(vault, { recursive: true, force: true });
      await pool.end();
    }
  },
);
