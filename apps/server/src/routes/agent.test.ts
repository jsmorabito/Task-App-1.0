import assert from 'node:assert/strict';
import { test } from 'node:test';

test('POST /agent/chat: 401 without a session, even with the API token', async () => {
  // Sign-in on; read when env is first imported, below.
  process.env.OWNER_PASSWORD_HASH = 'scrypt$00$00';
  process.env.SESSION_SECRET = 'x'.repeat(32);
  process.env.API_TOKEN = 'machine-token';
  const { agentRoutes } = await import('./agent');
  const body = JSON.stringify({
    chatId: crypto.randomUUID(),
    message: { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'hi' }] },
  });
  const cases: Record<string, string>[] = [
    { 'content-type': 'application/json' },
    { 'content-type': 'application/json', authorization: 'Bearer machine-token' },
  ];
  for (const headers of cases) {
    const res = await agentRoutes.request('/agent/chat', { method: 'POST', headers, body });
    assert.equal(res.status, 401);
  }
});
