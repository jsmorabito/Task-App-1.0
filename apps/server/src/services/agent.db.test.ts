import assert from 'node:assert/strict';
import { test } from 'node:test';
import { owner } from '../test-actors';

// Opt-in, like the other *.db.test.ts files: TEST_DATABASE_URL must name a test/scratch database.
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && /test|scratch/i.test(new URL(url).pathname);

test(
  'agent turn: calls a tool as the agent, streams the steps, stores both messages, sees page context',
  { skip: !safe && 'set TEST_DATABASE_URL to a test/scratch database' },
  async () => {
    process.env.DATABASE_URL = url; // read when `db` is first imported, below
    const { runMigrations } = await import('../db/migrate');
    const { db, schema } = await import('../db');
    const { and, eq } = await import('drizzle-orm');
    const { MockLanguageModelV4 } = await import('ai/test');
    const { simulateReadableStream } = await import('ai');
    const { runAgentTurn } = await import('./agent');
    const { getChat } = await import('./agent-chats');
    const { ownerUser } = await import('./users');
    const { createIssue } = await import('./issues');
    const { ensureDefaultTeam, listTeams } = await import('./teams');

    await runMigrations();
    const USER = await owner();
    await ensureDefaultTeam(USER);
    // A regular team: the intake team (workspace triage) refuses new issues while it is off.
    const [team] = (await listTeams(USER)).filter((x) => x.kind === 'team');
    const suffix = Date.now().toString(36);
    const page = await createIssue({ title: `page ${suffix}`, teamKey: team!.key }, USER);

    const usage = {
      inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 5, text: 5, reasoning: 0 },
    };
    const finish = (unified: 'tool-calls' | 'stop') => ({
      type: 'finish' as const,
      usage,
      finishReason: { unified, raw: unified },
    });
    // Step 1 calls create_issue; step 2 answers with text.
    const model = new MockLanguageModelV4({
      doStream: [
        {
          stream: simulateReadableStream({
            chunks: [
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'create_issue',
                input: JSON.stringify({
                  title: `agent ${suffix}`,
                  teamKey: team!.key,
                  priority: 2,
                }),
              },
              finish('tool-calls'),
            ],
          }),
        },
        {
          stream: simulateReadableStream({
            chunks: [
              { type: 'text-start', id: 't' },
              { type: 'text-delta', id: 't', delta: 'Created it.' },
              { type: 'text-end', id: 't' },
              finish('stop'),
            ],
          }),
        },
      ],
    });

    const chatId = crypto.randomUUID();
    const res = await runAgentTurn(
      {
        chatId,
        message: { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'Make an issue' }] },
        context: { kind: 'issue', id: page.identifier, label: page.identifier },
      },
      await ownerUser(USER),
      new AbortController().signal,
      { model },
    );
    const body = await res.text(); // drains the stream, which runs the tools and onEnd
    assert.match(body, /"type":"tool-output-available"/);
    assert.match(body, /Created it\./);

    // The page record reached the model's instructions.
    const firstCall = JSON.stringify(model.doStreamCalls[0]!.prompt);
    assert.ok(firstCall.includes(page.identifier), 'page context is in the prompt');
    assert.ok(model.doStreamCalls[0]!.tools?.some((t) => t.name === 'update_issue'));

    // The tool wrote as the agent.
    const [created] = await db
      .select()
      .from(schema.issues)
      .where(eq(schema.issues.title, `agent ${suffix}`));
    assert.equal(created?.priority, 2);
    const [row] = await db
      .select()
      .from(schema.issueHistory)
      .where(
        and(eq(schema.issueHistory.issueId, created!.id), eq(schema.issueHistory.field, 'created')),
      );
    assert.equal(row?.source, 'agent-chat');

    // Both messages are stored; the reply keeps its tool step and metadata.
    await new Promise((r) => setTimeout(r, 50)); // onEnd runs after the last chunk
    const chat = await getChat(chatId, USER);
    assert.equal(chat.title, 'Make an issue');
    assert.deepEqual(
      chat.messages.map((m) => m.role),
      ['user', 'assistant'],
    );
    assert.deepEqual(chat.messages[0]!.metadata, {
      context: { kind: 'issue', id: page.identifier, label: page.identifier },
    });
    const parts = chat.messages[1]!.parts as { type: string; state?: string }[];
    assert.ok(parts.some((p) => p.type === 'tool-create_issue' && p.state === 'output-available'));
    assert.equal((chat.messages[1]!.metadata as { model: string }).model, model.modelId);
  },
);

test(
  'agent turn: stopping keeps the partial reply, marked stopped, and runs no later tool',
  { skip: !safe && 'set TEST_DATABASE_URL to a test/scratch database' },
  async () => {
    process.env.DATABASE_URL = url;
    const { runMigrations } = await import('../db/migrate');
    const { MockLanguageModelV4 } = await import('ai/test');
    const { runAgentTurn } = await import('./agent');
    const { getChat } = await import('./agent-chats');
    const { ownerUser } = await import('./users');
    await runMigrations();
    const USER = await owner();

    const controller = new AbortController();
    // Streams some text, then hangs until aborted (a slow model the owner stops).
    const model = new MockLanguageModelV4({
      doStream: async ({ abortSignal }) => ({
        stream: new ReadableStream({
          start(c) {
            c.enqueue({ type: 'text-start', id: 't' });
            c.enqueue({ type: 'text-delta', id: 't', delta: 'Working on' });
            abortSignal?.addEventListener('abort', () => c.error(abortSignal.reason));
          },
        }),
      }),
    });
    const chatId = crypto.randomUUID();
    const res = await runAgentTurn(
      {
        chatId,
        message: { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'Slow one' }] },
      },
      await ownerUser(USER),
      controller.signal,
      { model },
    );
    const reader = res.body!.getReader();
    await reader.read(); // the stream has started
    await new Promise((r) => setTimeout(r, 50));
    controller.abort();
    await reader.cancel().catch(() => {}); // the browser goes away
    await new Promise((r) => setTimeout(r, 200));

    const chat = await getChat(chatId, USER);
    assert.equal(chat.messages.length, 2, 'the partial reply is stored');
    const reply = chat.messages[1]!;
    assert.equal((reply.metadata as { stopped?: boolean }).stopped, true);
    assert.ok(JSON.stringify(reply.parts).includes('Working on'));
    assert.equal(model.doStreamCalls.length, 1, 'no further step ran');
  },
);
