import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { merge3, patchFrom } from './merge';
import {
  cleanFileName,
  fileNameFor,
  noteFields,
  parseNote,
  renderNote,
  titleFromStem,
  type ParsedNote,
  type Snapshot,
} from './note';

const snap = (over: Partial<Snapshot> = {}): Snapshot => ({
  title: 'Read the paper',
  description: 'Some **notes**.',
  status: 'In Progress',
  priority: 2,
  dueDate: '2026-10-01',
  targetDate: '',
  labels: ['reading', 'research'],
  ...over,
});

const parse = (raw: string): ParsedNote => {
  const r = parseNote(raw);
  assert.ok(r.ok, 'expected note to parse');
  return r;
};

describe('parseNote', () => {
  it('treats a file with no frontmatter as all body', () => {
    const n = parse('just some text\n');
    assert.equal(n.doc, null);
    assert.equal(n.body, 'just some text\n');
  });

  it('refuses broken frontmatter instead of guessing', () => {
    const r = parseNote('---\nstatus: [unclosed\n---\nbody');
    assert.equal(r.ok, false);
  });

  it('reads an unquoted date as a string, not a Date', () => {
    const n = parse('---\ndue: 2026-10-01\n---\n');
    assert.equal(n.data.due, '2026-10-01');
  });

  it('tolerates a byte-order mark before the frontmatter', () => {
    assert.equal(parse('﻿---\nid: TSK-1\n---\nbody').data.id, 'TSK-1');
  });

  it('handles empty frontmatter and CRLF', () => {
    assert.equal(parse('---\n---\nhello').body, 'hello');
    assert.equal(parse('---\r\nid: TSK-1\r\n---\r\nbody\r\n').data.id, 'TSK-1');
  });
});

describe('renderNote', () => {
  it('round-trips a snapshot through a new note', () => {
    const s = snap({ targetDate: '2026-Q4' });
    const raw = renderNote('', parse(''), 'TSK-7', s);
    const note = parse(raw);
    assert.equal(note.data.id, 'TSK-7');
    assert.deepEqual(note.data.aliases, ['TSK-7']);
    assert.equal(note.data.priority, 'high');
    assert.deepEqual(noteFields(note, 'TSK-7 Read the paper', 'TSK-7', s.title), s);
  });

  it('is byte-for-byte idempotent — an in-sync note is never rewritten', () => {
    const s = snap();
    const once = renderNote('', parse(''), 'TSK-7', s);
    const twice = renderNote(once, parse(once), 'TSK-7', s);
    assert.equal(twice, once);
  });

  it('leaves a hand-formatted note alone when it already matches', () => {
    const raw =
      '---\nid: TSK-7\naliases: [TSK-7]\nstatus: in progress\npriority: 2\ndue: 2026-10-01\nlabels: [research, reading]\n---\n\n\nSome **notes**.   \n\n';
    assert.equal(renderNote(raw, parse(raw), 'TSK-7', snap()), raw);
  });

  it('preserves properties and comments the user added', () => {
    const raw =
      '---\nid: TSK-7\naliases: [TSK-7]\n# my own note\ntags: [project/alpha]\nstatus: Todo\npriority: high\n---\nbody';
    const out = renderNote(
      raw,
      parse(raw),
      'TSK-7',
      snap({ status: 'Done', description: 'body', dueDate: '', labels: [] }),
    );
    assert.match(out, /# my own note/);
    assert.match(out, /tags: \[ ?project\/alpha ?\]/);
    assert.match(out, /status: Done/);
  });

  it('adds frontmatter to a bare note without losing its text', () => {
    const raw = 'Buy oat milk\nand eggs\n';
    const out = renderNote(
      raw,
      parse(raw),
      'TSK-9',
      snap({ description: 'Buy oat milk\nand eggs', dueDate: '', labels: [] }),
    );
    assert.ok(out.startsWith('---\nid: TSK-9\n'));
    assert.ok(out.endsWith('---\nBuy oat milk\nand eggs\n'));
  });

  it('removes due/labels when the app clears them', () => {
    const s = snap();
    const raw = renderNote('', parse(''), 'TSK-7', s);
    const cleared = renderNote(raw, parse(raw), 'TSK-7', snap({ dueDate: '', labels: [] }));
    const data = parse(cleared).data;
    assert.equal('due' in data, false);
    assert.equal('labels' in data, false);
  });
});

describe('titles and filenames', () => {
  it('strips characters Obsidian dislikes', () => {
    assert.equal(cleanFileName('Fix: a/b? [wip] #1'), 'Fix ab wip 1');
    assert.equal(fileNameFor('TSK-1', 'Ship it'), 'TSK-1 Ship it.md');
  });

  it("doesn't mistake a sanitized filename for a rename", () => {
    const title = 'Fix: login/logout?';
    const stem = fileNameFor('TSK-1', title).replace(/\.md$/, '');
    assert.equal(titleFromStem(stem, 'TSK-1', title), title);
  });

  it('reads a rename made in Obsidian, with or without the identifier', () => {
    assert.equal(titleFromStem('TSK-1 New name', 'TSK-1', 'Old name'), 'New name');
    assert.equal(titleFromStem('Totally different', 'TSK-1', 'Old name'), 'Totally different');
  });

  it("strips a note's old identifier after the issue moved to another team", () => {
    const note = parse('---\nid: TSK-12\n---\n');
    assert.equal(noteFields(note, 'TSK-12 Gift', 'ENG-3', 'Gift').title, 'Gift');
    assert.equal(noteFields(note, 'ENG-3 Gift', 'ENG-3', 'Gift').title, 'Gift');
  });
});

describe('noteFields', () => {
  const fields = (fm: string) => noteFields(parse(`---\n${fm}\n---\n`), 'x', null);

  it('accepts priority as a word or a number', () => {
    assert.equal(fields('priority: Urgent').priority, 1);
    assert.equal(fields('priority: 3').priority, 3);
    assert.equal(fields('priority:').priority, 0);
    assert.equal(fields('priority: banana').priority, undefined);
  });

  it('normalizes labels and ignores garbage dates', () => {
    assert.deepEqual(fields('labels: ["#b", a, b]').labels, ['a', 'b']);
    assert.equal(fields('due: someday').dueDate, undefined);
    assert.equal(fields('due:').dueDate, '');
  });

  it('leaves absent fields undefined so the app value stands', () => {
    const f = fields('id: TSK-1');
    assert.equal(f.status, undefined);
    assert.equal(f.priority, undefined);
    assert.equal(f.labels, undefined);
  });
});

describe('target', () => {
  const fields = (fm: string) => noteFields(parse(`---\n${fm}\n---\n`), 'x', null);
  const blank = renderNote('', parse(''), 'TSK-7', snap());

  it('round-trips every issue resolution', () => {
    for (const t of ['2026-11', '2026-Q4', '2026-H2', '2026']) {
      const raw = renderNote(blank, parse(blank), 'TSK-7', snap({ targetDate: t }));
      assert.match(raw, new RegExp(`^target: ${t}$`, 'm'));
      assert.equal(fields(`target: ${t}`).targetDate, t);
      assert.equal(
        renderNote(raw, parse(raw), 'TSK-7', snap({ targetDate: t })),
        raw,
        'idempotent',
      );
    }
  });

  it('reads a bare year that YAML parsed as a number', () => {
    assert.equal(typeof parse('---\ntarget: 2027\n---\n').data.target, 'number');
    assert.equal(fields('target: 2027').targetDate, '2027');
  });

  it('ignores a target it cannot read, and leaves it in the note', () => {
    assert.equal(fields('target: soon').targetDate, undefined);
    assert.equal(fields('target: 2026-11-12').targetDate, undefined, 'a day is not a target');
    const raw = blank.replace('---\n', '---\ntarget: soon\n');
    assert.equal(renderNote(raw, parse(raw), 'TSK-7', snap({ targetDate: '2026-Q4' })), raw);
    assert.equal(merge3(snap(), snap(), { targetDate: undefined }, 1, 2).targetDate, '');
  });

  it('removes the property when the app clears it', () => {
    const raw = renderNote(blank, parse(blank), 'TSK-7', snap({ targetDate: '2026-Q4' }));
    const cleared = renderNote(raw, parse(raw), 'TSK-7', snap());
    assert.equal('target' in parse(cleared).data, false);
  });

  it('merges a note edit into a patch', () => {
    const db = snap({ targetDate: '2026-Q4' });
    const m = merge3(db, db, { targetDate: fields('target: 2027').targetDate }, 1000, 2000);
    assert.deepEqual(patchFrom(db, m), { targetDate: '2027' });
    assert.deepEqual(patchFrom(db, snap()), { targetDate: null });
  });

  it('treats a base saved before targets existed as having none', () => {
    const { targetDate: _, ...old } = snap();
    const db = snap({ targetDate: '2026-Q4' });
    // The app set it since; a note without the property has no opinion.
    assert.equal(merge3(old as Snapshot, db, {}, 1, 2).targetDate, '2026-Q4');
    // The note set it: the note wins.
    assert.equal(merge3(old as Snapshot, snap(), { targetDate: '2027' }, 2, 1).targetDate, '2027');
  });
});

describe('merge3', () => {
  const base = snap();

  it('takes the note edit when only the note changed', () => {
    const m = merge3(base, base, { status: 'Done' }, 1000, 2000);
    assert.equal(m.status, 'Done');
  });

  it('keeps the app edit when only the app changed', () => {
    const db = snap({ priority: 1 });
    assert.equal(merge3(base, db, { priority: 2 }, 2000, 1000).priority, 1);
  });

  it('merges edits to different fields made on both sides', () => {
    const db = snap({ status: 'Done' });
    const m = merge3(base, db, { description: 'edited in Obsidian' }, 1000, 2000);
    assert.equal(m.status, 'Done');
    assert.equal(m.description, 'edited in Obsidian');
  });

  it('breaks a same-field conflict by recency', () => {
    const db = snap({ status: 'Done' });
    assert.equal(merge3(base, db, { status: 'Canceled' }, 1000, 2000).status, 'Canceled');
    assert.equal(merge3(base, db, { status: 'Canceled' }, 3000, 2000).status, 'Done');
  });

  it('uses recency alone when there is no base', () => {
    const db = snap({ status: 'Done' });
    assert.equal(merge3(null, db, { status: 'Todo' }, 1000, 2000).status, 'Todo');
    assert.equal(merge3(null, db, { status: 'Todo' }, 3000, 2000).status, 'Done');
  });

  it('ignores case-only status differences', () => {
    assert.equal(patchFrom(base, merge3(base, base, { status: 'in progress' }, 1, 2)), null);
  });
});

describe('patchFrom', () => {
  it('returns null when nothing differs', () => {
    assert.equal(patchFrom(snap(), snap()), null);
  });

  it('maps cleared fields to null', () => {
    const patch = patchFrom(snap(), snap({ description: '', dueDate: '' }));
    assert.deepEqual(patch, { description: null, dueDate: null });
  });
});
