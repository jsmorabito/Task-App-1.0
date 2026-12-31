import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FIRST_WORKSPACE } from '../../services/scope';

test('agent tRPC router: anyone signed in opens it, not the API token', async () => {
  const { agentRouter } = await import('./agent');
  const person = (role: 'owner' | 'member', isServerOwner: boolean) => ({
    ...FIRST_WORKSPACE,
    id: 'u',
    name: 'N',
    email: null,
    role,
    isServerOwner,
  });
  const as = (...who: Parameters<typeof person>) =>
    agentRouter.createCaller({ auth: 'session', account: null, person: person(...who) });
  const asToken = agentRouter.createCaller({
    auth: 'token',
    account: null,
    person: person('owner', true),
  });
  await assert.rejects(() => asToken.status(), /Sign in required/);
  assert.equal(typeof (await as('member', false).status()).configured, 'boolean');
  assert.equal(typeof (await as('member', true).status()).configured, 'boolean');
});
