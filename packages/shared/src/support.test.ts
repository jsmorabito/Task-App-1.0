import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newIssueUrl, supportIssue } from './support';

test('supportIssue: the first line is the title, the body has everything and the version', () => {
  assert.deepEqual(supportIssue('  Drag is stuck\nOn the week board  ', '1.2.3'), {
    title: 'Drag is stuck',
    body: 'Drag is stuck\nOn the week board\n\n---\nSent from Tasker 1.2.3',
  });
});

test('supportIssue: a long first line is cut, never through an emoji', () => {
  const { title, body } = supportIssue('🙂'.repeat(100), '1.2.3');
  assert.equal(title, `${'🙂'.repeat(79)}…`);
  assert.ok(body.startsWith('🙂'.repeat(100)));
});

test('supportIssue: names nobody on GitHub', () => {
  const { title, body } = supportIssue('Tell @sam', '1.2.3');
  assert.doesNotMatch(title + body, /@\w/);
});

test('newIssueUrl: the text survives the address', () => {
  const params = new URL(newIssueUrl('A & B #1\n100%?', '1.2.3')).searchParams;
  assert.equal(params.get('title'), 'A & B #1');
  assert.match(params.get('body')!, /^A & B #1\n100%\?\n/);
});
