import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildSuggestionPrompt,
  inputHash,
  normalizeSuggestions,
  searchTerms,
} from './triage-suggestions-core';

describe('inputHash', () => {
  const base = { title: 'Leak', description: 'bathroom', teamId: 't1' };
  it('changes with the title, the description or the team', () => {
    const h = inputHash(base);
    assert.equal(inputHash({ ...base }), h);
    assert.notEqual(inputHash({ ...base, title: 'Leak!' }), h);
    assert.notEqual(inputHash({ ...base, description: null }), h);
    assert.notEqual(inputHash({ ...base, teamId: 't2' }), h);
  });
  it('does not confuse fields that run together', () => {
    assert.notEqual(
      inputHash({ title: 'ab', description: 'c', teamId: 't' }),
      inputHash({ title: 'a', description: 'bc', teamId: 't' }),
    );
  });
});

describe('searchTerms', () => {
  it('keeps meaningful words once, lowercased, OR-ed', () => {
    assert.equal(
      searchTerms('Ask the landlord about the LEAK', 'The leak is in the bathroom.'),
      'ask | landlord | leak | bathroom',
    );
  });
  it('drops punctuation that would break a tsquery', () => {
    assert.equal(
      searchTerms("Plugin's crash: (startup) & 'quote' | !", null),
      'plugin | crash | startup | quote',
    );
  });
  it('is empty when nothing is left', () => {
    assert.equal(searchTerms('a the of', ''), '');
    assert.equal(searchTerms('!!!', null), '');
  });
  it('caps the terms', () => {
    const many = Array.from({ length: 80 }, (_, i) => `word${i}`).join(' ');
    assert.equal(searchTerms(many, null).split(' | ').length, 30);
  });
});

describe('buildSuggestionPrompt', () => {
  it('lists teams only for an unrouted issue, and clips long text', () => {
    const routed = buildSuggestionPrompt({
      issue: { title: 'x', description: 'y'.repeat(5000), labels: ['Bug'] },
      teams: null,
      labels: [{ name: 'Idea', description: 'Not yet a task' }],
      candidates: [{ identifier: 'MUS-4', title: 'Bridge idea' }],
    });
    assert.ok(!routed.prompt.includes('Teams ('));
    assert.match(routed.system, /team: always null/);
    assert.ok(routed.prompt.length < 4600);
    assert.match(routed.prompt, /- Idea: Not yet a task/);
    assert.match(routed.prompt, /- MUS-4: Bridge idea/);
    assert.match(routed.prompt, /already has: Bug/);

    const unrouted = buildSuggestionPrompt({
      issue: { title: 'x', description: null, labels: [] },
      teams: [{ key: 'MUS', name: 'Music', parent: null, examples: ['Song idea', 'Riff'] }],
      labels: [{ name: 'Idea', description: null, teamKey: 'MUS' }],
      candidates: [],
    });
    assert.match(unrouted.prompt, /- MUS: Music\n {2}e\.g\. Song idea \/ Riff/);
    assert.match(unrouted.prompt, /- Idea \[MUS\]/);
    assert.match(unrouted.prompt, /candidates[^\n]*\n\(none\)$/i);
  });
});

describe('normalizeSuggestions', () => {
  const offered = {
    teams: [
      { id: 't-mus', key: 'MUS' },
      { id: 't-ten', key: 'TEN' },
    ],
    labels: [
      { name: 'Idea', description: null, teamKey: 'MUS' },
      { name: 'Bills', description: null, teamKey: 'TEN' },
      { name: 'Urgent', description: null, teamKey: 'TEN' },
    ],
    candidates: [{ issueId: 'i4', identifier: 'MUS-4' }],
    issueLabels: ['Urgent'],
  };

  it('keeps real names in their real spelling, with trimmed reasons', () => {
    const n = normalizeSuggestions(
      {
        team: { key: 'ten', reason: '  The landlord\n handles it.  ' },
        labels: [{ name: 'bills', reason: 'money' }],
        duplicates: [{ identifier: 'mus-4', reason: 'same' }],
      },
      offered,
    );
    assert.deepEqual(n.team, { id: 't-ten', key: 'TEN', reason: 'The landlord handles it.' });
    assert.deepEqual(n.labels, [{ name: 'Bills', reason: 'money' }]);
    assert.deepEqual(n.duplicates, [{ issueId: 'i4', identifier: 'MUS-4', reason: 'same' }]);
  });

  it('drops invented teams, labels and issues, labels already on it, and other teams’ labels', () => {
    const n = normalizeSuggestions(
      {
        team: { key: 'PLUMB', reason: 'x' },
        labels: [
          { name: 'plumbing', reason: 'x' },
          { name: 'Urgent', reason: 'x' },
          { name: 'Idea', reason: 'x' },
        ],
        duplicates: [{ identifier: 'TSK-99', reason: 'x' }],
      },
      { ...offered },
    );
    assert.equal(n.team, null);
    // An unrouted issue with no (real) team suggestion gets no labels: there is no team for them.
    assert.deepEqual(n.labels, []);
    assert.deepEqual(n.duplicates, []);

    const routed = normalizeSuggestions(
      {
        team: null,
        labels: [
          { name: 'Urgent', reason: 'x' },
          { name: 'Idea', reason: 'x' },
        ],
        duplicates: [],
      },
      { ...offered, teams: null },
    );
    // A routed issue: any offered label may stand (Idea), but not one it has (Urgent).
    assert.deepEqual(
      routed.labels.map((l) => l.name),
      ['Idea'],
    );

    const withTeam = normalizeSuggestions(
      {
        team: { key: 'TEN', reason: 'x' },
        labels: [{ name: 'Idea', reason: 'x' }],
        duplicates: [],
      },
      offered,
    );
    assert.deepEqual(withTeam.labels, [], 'Idea is MUS’s, and the issue goes to TEN');
  });

  it('suggests no team when none was asked for, and caps each list at 3', () => {
    const labels = ['A', 'B', 'C', 'D'].map((name) => ({ name, description: null }));
    const n = normalizeSuggestions(
      {
        team: { key: 'MUS', reason: 'x' },
        labels: [...labels, { name: 'a', description: null }].map((l) => ({
          name: l.name,
          reason: 'x',
        })),
        duplicates: [],
      },
      { teams: null, labels, candidates: [], issueLabels: [] },
    );
    assert.equal(n.team, null);
    assert.deepEqual(
      n.labels.map((l) => l.name),
      ['A', 'B', 'C'],
    );
  });
});
