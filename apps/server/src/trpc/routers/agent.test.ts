import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FIRST_WORKSPACE } from '../../services/scope';

test('agent tRPC router: only the server owner opens it, not the API token or anyone else', async () => {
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
  await assert.rejects(() => as('member', false).status(), /server owner/);
  await assert.rejects(() => as('owner', false).list(), /server owner/);
  assert.equal(typeof (await as('member', true).status()).configured, 'boolean');
});
