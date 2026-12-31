import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { crc32, deflateSync } from 'node:zlib';
import { owner, USER } from './test-actors';

// Opt-in, like the other *.db.test.ts files: TEST_DATABASE_URL must name a test/scratch database.
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && /test|scratch/i.test(new URL(url).pathname);

type Part = { type: string; text?: string; data?: string; mimeType?: string };

test(
  'images over MCP: seen with their issue, added from base64 or a public address',
  { skip: !safe && 'set TEST_DATABASE_URL to a test/scratch database' },
  async (t) => {
    process.env.DATABASE_URL = url; // read when `db` is first imported, below
    const { runMigrations } = await import('./db/migrate');
    const { db, schema, pool } = await import('./db');
    const { and, eq } = await import('drizzle-orm');
    const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
    const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');
    const { createMcpServer } = await import('./mcp-tools');
    const { createImage } = await import('./services/images');
    const issues = await import('./services/issues');
    const { ensureDefaultTeam } = await import('./services/teams');
    const { createWorkspace } = await import('./services/workspaces');
    const { ownerUser } = await import('./services/users');
    await runMigrations();
    await ensureDefaultTeam(USER);

    const [a, b] = InMemoryTransport.createLinkedPair();
    await createMcpServer(() => owner('mcp')).connect(a);
    const client = new Client({ name: 'test', version: '1' });
    await client.connect(b);
    const call = async (name: string, args: Record<string, unknown>) => {
      const res = await client.callTool({ name, arguments: args });
      return { parts: res.content as Part[], failed: res.isError === true };
    };
    const ok = async (name: string, args: Record<string, unknown>) => {
      const { parts, failed } = await call(name, args);
      assert.ok(!failed, parts[0]?.text);
      return {
        result: JSON.parse(parts[0]!.text!),
        images: parts.filter((p) => p.type === 'image'),
        parts,
      };
    };
    const refused = async (args: Record<string, unknown>, why: RegExp) => {
      const count = () => db.$count(schema.issueImages);
      const before = await count();
      const { parts, failed } = await call('add_image', args);
      assert.ok(failed);
      assert.match(parts[0]!.text!, why);
      assert.equal(await count(), before);
    };

    const chunk = (name: string, data: Buffer) => {
      const body = Buffer.concat([Buffer.from(name), data]);
      const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
      length.writeUInt32BE(data.length);
      sum.writeUInt32BE(crc32(body));
      return Buffer.concat([length, body, sum]);
    };
    /** A PNG 1 wide and `height` high, with `size` bytes of filling. */
    const png = (size = 20, height = 1) => {
      const header = Buffer.from([0, 0, 0, 1, 0, 0, 0, 0, 8, 0, 0, 0, 0]);
      header.writeUInt32BE(height, 4);
      return Buffer.concat([
        Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'),
        chunk('IHDR', header),
        chunk('tEXt', Buffer.alloc(size, 1)),
        chunk('IDAT', deflateSync(Buffer.alloc(2 * height))),
        chunk('IEND', Buffer.alloc(0)),
      ]);
    };
    const add = async (size?: number, height?: number) =>
      (await createImage(png(size, height), USER)).id;
    const ref = (id: string) => `![shot](/files/${id})`;

    const server = createServer((req, res) => {
      if (req.url === '/moved') return void res.writeHead(302, { location: '/a.png' }).end();
      if (req.url === '/page') return void res.end('<html></html>');
      if (req.url === '/big') return void res.end(png(11 * 1024 * 1024));
      if (req.url === '/a.png') return void res.end(png());
      res.writeHead(404).end(png());
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const site = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    t.after(async () => {
      delete process.env.LINK_PREVIEW_ALLOW_PRIVATE;
      await client.close();
      server.close();
      await pool.end();
    });

    await t.test('an issue comes with the images of its description and comments', async () => {
      const [one, two] = [await add(), await add(30)];
      const issue = await issues.createIssue(
        { title: 'seen', description: `Look:\n${ref(one)}\n${ref(one)}` },
        USER,
      );
      await issues.addComment(issue.id, ref(two), USER);
      const { images, parts } = await ok('get_issue', { ref: issue.identifier });
      assert.deepEqual(
        images.map((i) => [i.mimeType, i.data]),
        [
          ['image/png', png().toString('base64')],
          ['image/png', png(30).toString('base64')],
        ],
      );
      assert.equal(parts[1]!.text, `/files/${one}`);
    });

    const issueWith = (ids: string[], text = '') =>
      issues.createIssue({ title: 'shown', description: [text, ...ids.map(ref)].join('\n') }, USER);
    const size = (parts: Part[]) => JSON.stringify(parts).length;

    await t.test(
      'an answer stays under 1 MB, its text included; get_image shows the rest',
      async () => {
        const [one, two, small] = [await add(400_000), await add(400_000), await add()];
        const issue = await issueWith([one, two, small]);
        const { images, parts } = await ok('get_issue', { ref: issue.identifier });
        assert.equal(images.length, 2);
        assert.match(parts.at(-1)!.text!, new RegExp(`get_image: /files/${two}$`));
        assert.ok(size(parts) < 1024 * 1024);
        assert.equal((await ok('get_image', { id: `/files/${two}` })).images.length, 1);

        const wordy = await issueWith([one, small], 'x'.repeat(900_000));
        const long = await ok('get_issue', { ref: wordy.identifier });
        assert.equal(long.images.length, 1);
        assert.ok(size(long.parts) < 1024 * 1024);
        assert.ok((await call('get_image', { id: 'nonsense' })).failed);
      },
    );

    await t.test('the first five are shown, the others named', async () => {
      const ids = await Promise.all(Array.from({ length: 7 }, () => add()));
      const issue = await issueWith(ids);
      const { images, parts } = await ok('get_issue', { ref: issue.identifier });
      assert.equal(images.length, 5);
      assert.ok(parts.at(-1)!.text!.endsWith(`/files/${ids[5]}, /files/${ids[6]}`));
    });

    await t.test('one Claude would refuse is never sent', async () => {
      const cut = (await createImage(png().subarray(0, 40), USER)).id;
      const never = [await add(20, 8001), await add(800_000), cut];
      const fine = await add(20, 8000);
      const issue = await issueWith([...never, fine]);
      const { images, parts } = await ok('get_issue', { ref: issue.identifier });
      assert.equal(images.length, 1);
      assert.match(parts.at(-1)!.text!, /Too large or damaged/);
      for (const id of never) {
        assert.ok(parts.at(-1)!.text!.includes(id));
        const alone = await ok('get_image', { id });
        assert.equal(alone.images.length, 0);
        assert.match(alone.parts.at(-1)!.text!, /Too large or damaged/);
      }
    });

    await t.test('an image of another workspace is absent, even for someone in both', async () => {
      const me = await ownerUser(USER);
      const stamp = Date.now().toString(36);
      await createWorkspace(me.id, {
        name: `Images ${stamp}`,
        slug: `images-${stamp}`,
        teamKey: 'IMG',
      });
      const [there] = await db
        .select()
        .from(schema.workspaces)
        .where(eq(schema.workspaces.slug, `images-${stamp}`));
      const { id } = await createImage(png(), { ...USER, workspaceId: there!.id });
      const issue = await issues.createIssue({ title: 'copied', description: ref(id) }, USER);
      assert.equal((await ok('get_issue', { ref: issue.identifier })).images.length, 0);
      assert.ok((await call('get_image', { id })).failed);
    });

    await t.test('added from base64: returned as Markdown, or put in the issue', async () => {
      const data = png().toString('base64');
      const loose = await ok('add_image', {
        data: `data:image/png;base64,${data}`,
        alt: 'a [b](c)',
      });
      assert.equal(loose.result.markdown, `![a b (c)](/files/${loose.result.id})`);

      const issue = await issues.createIssue({ title: 'gets one', description: 'Text' }, USER);
      const { result } = await ok('add_image', { ref: issue.identifier, data });
      const after = await issues.getIssue(issue.id, USER);
      assert.equal(after.description, `Text\n\n![image](/files/${result.id})`);
      const changes = await db
        .select()
        .from(schema.issueHistory)
        .where(
          and(
            eq(schema.issueHistory.issueId, issue.id),
            eq(schema.issueHistory.field, 'description'),
          ),
        );
      assert.deepEqual(
        changes.map((c) => c.source),
        ['mcp'],
      );
    });

    await t.test('added from an address, redirects included', async () => {
      process.env.LINK_PREVIEW_ALLOW_PRIVATE = '1';
      const { result } = await ok('add_image', { url: `${site}/moved` });
      assert.equal(
        (await ok('get_image', { id: result.id })).images[0]!.data,
        png().toString('base64'),
      );
      await refused({ url: `${site}/page` }, /Only PNG/);
      await refused({ url: `${site}/big` }, /over 10 MB/);
      await refused({ url: `${site}/none` }, /Couldn't read/);
    });

    await t.test('refused, with nothing stored', async () => {
      delete process.env.LINK_PREVIEW_ALLOW_PRIVATE;
      const data = png().toString('base64');
      await refused({ url: `${site}/a.png` }, /Couldn't read/);
      await refused({ url: 'http://localhost:4100/a.png' }, /Couldn't read/);
      await refused({ url: 'file:///etc/passwd' }, /not a web address/);
      await refused({ data: Buffer.from('<svg/>').toString('base64') }, /Only PNG/);
      await refused({ data: data.slice(0, 80) }, /cut off or damaged/);
      await refused({ data, url: `${site}/a.png` }, /either/);
      await refused({}, /either/);
      await refused({ ref: 'NOPE-1', data }, /not found/i);
    });
  },
);
