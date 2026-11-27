import assert from 'node:assert/strict';
import { test } from 'node:test';

// Opt-in, like the other *.db.test.ts files: TEST_DATABASE_URL must name a test/scratch database.
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && /test|scratch/i.test(new URL(url).pathname);

test(
  'agent chats: newest first, messages in order and replaced by id, rename, delete cascades',
  { skip: !safe && 'set TEST_DATABASE_URL to a test/scratch database' },
  async () => {
    process.env.DATABASE_URL = url; // read when `db` is first imported, below
    const { runMigrations } = await import('../db/migrate');
    const { db, schema } = await import('../db');
    const { eq } = await import('drizzle-orm');
    const chats = await import('./agent-chats');

    await runMigrations();
    const text = (t: string) => [{ type: 'text', text: t }];

    const first = await chats.createChat('  Summarize\nthis project please  ');
    assert.equal(first.title, 'Summarize');
    assert.equal(chats.titleFrom('x'.repeat(200)).length, 80);
    const second = await chats.createChat('second');

    await chats.saveMessage(first.id, { id: 'u1', role: 'user', parts: text('hi') });
    await chats.saveMessage(first.id, { id: 'a1', role: 'assistant', parts: text('partial') });
    // A reply saved again (it grew) replaces itself and keeps its place.
    await chats.saveMessage(first.id, {
      id: 'a1',
      role: 'assistant',
      parts: text('done'),
      metadata: { model: 'm' },
    });
    await chats.saveMessage(first.id, { id: 'u2', role: 'user', parts: text('more') });

    const got = await chats.getChat(first.id);
    assert.deepEqual(
      got.messages.map((m) => m.id),
      ['u1', 'a1', 'u2'],
    );
    assert.deepEqual(got.messages[1]!.parts, text('done'));
    assert.deepEqual(got.messages[1]!.metadata, { model: 'm' });

    // The chat with the latest message lists first.
    const listed = (await chats.listChats()).map((c) => c.id);
    assert.ok(listed.indexOf(first.id) < listed.indexOf(second.id));

    // A retry of u2 drops what followed it; earlier messages stay.
    await chats.saveMessage(first.id, { id: 'a2', role: 'assistant', parts: text('broken') });
    await chats.deleteMessagesAfter(first.id, 'u2');
    assert.deepEqual(
      (await chats.getChat(first.id)).messages.map((m) => m.id),
      ['u1', 'a1', 'u2'],
    );

    const renamed = await chats.renameChat(first.id, '  Project  recap ');
    assert.equal(renamed.title, 'Project recap');
    assert.equal(renamed.titleCustom, true);
    await assert.rejects(() => chats.renameChat(first.id, '   '));

    await chats.deleteChat(first.id);
    await assert.rejects(() => chats.getChat(first.id));
    const left = await db
      .select()
      .from(schema.agentMessages)
      .where(eq(schema.agentMessages.chatId, first.id));
    assert.equal(left.length, 0);
    await chats.deleteChat(second.id);
  },
);
