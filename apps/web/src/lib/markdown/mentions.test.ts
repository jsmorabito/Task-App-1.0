import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isInternalPath, matchMentions, mentionMarkdown, type MentionItem } from './mentions';

const items: MentionItem[] = [
  { kind: 'project', ref: 'p1', label: 'Kitchen remodel' },
  { kind: 'issue', ref: 'TSK-1', label: 'TSK-1', detail: 'Order the sink' },
  { kind: 'issue', ref: 'TSK-12', label: 'TSK-12', detail: 'Pick tile' },
  { kind: 'initiative', ref: 'i1', label: 'Home' },
];

describe('matchMentions', () => {
  it('groups issues, then projects, then initiatives', () => {
    assert.deepEqual(
      matchMentions(items, '').map((i) => i.ref),
      ['TSK-1', 'TSK-12', 'p1', 'i1'],
    );
  });

  it('puts people first, and writes them with an at sign', () => {
    const sam: MentionItem = { kind: 'person', ref: 'a1', label: 'Sam' };
    assert.equal(matchMentions([...items, sam], '')[0], sam);
    assert.equal(mentionMarkdown(sam), '[@Sam](/person/a1)');
  });

  it('matches an identifier, a title word, and ranks prefixes first', () => {
    assert.deepEqual(
      matchMentions(items, 'tsk-1').map((i) => i.ref),
      ['TSK-1', 'TSK-12'],
    );
    assert.deepEqual(
      matchMentions(items, 'sink').map((i) => i.ref),
      ['TSK-1'],
    );
  });
});

describe('mention links', () => {
  it('writes an ordinary markdown link to an in-app path', () => {
    assert.equal(mentionMarkdown(items[1]!), '[TSK-1](/issue/TSK-1)');
    assert.equal(isInternalPath('/issue/TSK-1'), true);
    assert.equal(isInternalPath('https://example.com/issue/1'), false);
  });
});
