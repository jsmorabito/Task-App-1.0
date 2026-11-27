import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeStep } from './agentSteps';

const P = '7f0c2a52-0000-4000-8000-000000000001';
const I = '7f0c2a52-0000-4000-8000-000000000002';
const OTHER = '7f0c2a52-0000-4000-8000-000000000099';

test('issues link by identifier, from the output or the ref', () => {
  assert.deepEqual(describeStep('update_issue', { ref: 'TSK-1' }, { identifier: 'TSK-1' }), {
    verb: 'Updated issue',
    target: 'TSK-1',
    href: '/issue/TSK-1',
  });
  assert.equal(describeStep('add_comment', { ref: 'TSK-9' }, { id: OTHER }).href, '/issue/TSK-9');
  assert.deepEqual(describeStep('list_issues', {}, [1, 2, 3]), {
    verb: 'Listed issues',
    target: '(3)',
  });
});

test("a project or initiative tool's own record uses its id", () => {
  assert.equal(describeStep('create_project', {}, { id: P, name: 'Launch' }).href, `/project/${P}`);
  assert.equal(describeStep('update_initiative', { id: I }, { id: I }).href, `/initiative/${I}`);
});

test("other tools link the project/initiative in their input, never the output's own id", () => {
  // The output id is the update's / comment's, which is not a page.
  assert.equal(
    describeStep('post_project_update', { projectId: P }, { id: OTHER }).href,
    `/project/${P}`,
  );
  assert.equal(
    describeStep('add_project_comment', { projectId: P }, { id: OTHER }).href,
    `/project/${P}`,
  );
  assert.equal(
    describeStep('add_project_to_initiative', { projectId: P, initiativeId: I }, { id: OTHER })
      .href,
    `/initiative/${I}`,
  );
  assert.equal(
    describeStep('create_milestone', { projectId: P }, { id: OTHER }).href,
    `/project/${P}`,
  );
  assert.equal(describeStep('list_teams', undefined, undefined).href, undefined);
});
