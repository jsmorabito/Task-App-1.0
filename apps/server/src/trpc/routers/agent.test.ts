import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Role } from '../../services/users';

test('agent tRPC router: only the owner opens it, not the API token or anyone else', async () => {
  const { agentRouter } = await import('./agent');
  const as = (role: Role) =>
    agentRouter.createCaller({ authed: true, user: { id: 'u', name: 'N', email: null, role } });
  const asToken = agentRouter.createCaller({ authed: true, user: null });
  await assert.rejects(() => asToken.status(), /Sign in required/);
  await assert.rejects(() => as('member').status(), /owner/);
  await assert.rejects(() => as('admin').list(), /owner/);
  assert.equal(typeof (await as('owner').status()).configured, 'boolean');
});
