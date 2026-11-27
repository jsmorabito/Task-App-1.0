import assert from 'node:assert/strict';
import { test } from 'node:test';

test('agent tRPC router: a session opens it, the API token alone does not', async () => {
  const { agentRouter } = await import('./agent');
  const asToken = agentRouter.createCaller({ authed: true, session: false });
  await assert.rejects(() => asToken.status(), /Sign in required/);
  const asSession = agentRouter.createCaller({ authed: true, session: true });
  assert.equal(typeof (await asSession.status()).configured, 'boolean');
});
