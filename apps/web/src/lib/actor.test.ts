import assert from 'node:assert/strict';
import { test } from 'node:test';
import { actorName } from './actor';

test('an entry names the person, and what they went through', () => {
  const sam = { id: 's', name: 'Sam' };
  assert.equal(actorName({ source: 'user', by: sam }, 's'), 'You');
  assert.equal(actorName({ source: 'user', by: sam }, 'a'), 'Sam');
  assert.equal(actorName({ source: 'user', by: null }, 'a'), 'Someone');
  assert.equal(actorName({ source: 'user', by: null }, undefined), 'Someone');
  assert.equal(actorName({ source: 'mcp', by: sam }, 'a'), 'Claude (Sam)');
  assert.equal(actorName({ source: 'mcp', by: sam }, 's'), 'Claude (you)');
  assert.equal(actorName({ source: 'agent-chat', by: sam }, 'a'), 'Agent (Sam)');
  assert.equal(actorName({ source: 'generic', by: null }, 'a'), 'Generic');
  assert.equal(actorName({ source: 'triage-rule', by: null }, 'a'), 'Triage rule');
});
