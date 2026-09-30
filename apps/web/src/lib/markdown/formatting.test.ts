import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { markdown } from '@codemirror/lang-markdown';
import { EditorSelection, EditorState } from '@codemirror/state';
import { Strikethrough, TaskList } from '@lezer/markdown';
import { activeFormats, commands, type Command } from './formatting';

/** `|` marks a cursor, `{…}` a selection; the result is written back the same way. */
function apply(input: string, command: Command) {
  const from = input.search(/[|{]/);
  const to = input.includes('{') ? input.indexOf('}') - 1 : from;
  const doc = input.replace(/[|{}]/g, '');
  const state = EditorState.create({
    doc,
    selection: EditorSelection.range(from, to),
    extensions: markdown({ extensions: [Strikethrough, TaskList] }),
  });
  const spec = command(state);
  if (!spec) return null;
  const next = state.update(spec).state;
  const sel = next.selection.main;
  const text = next.doc.toString();
  return sel.empty
    ? text.slice(0, sel.from) + '|' + text.slice(sel.from)
    : text.slice(0, sel.from) + '{' + text.slice(sel.from, sel.to) + '}' + text.slice(sel.to);
}

function active(input: string) {
  const from = input.indexOf('|');
  const state = EditorState.create({
    doc: input.replace('|', ''),
    selection: EditorSelection.cursor(from),
    extensions: markdown({ extensions: [Strikethrough, TaskList] }),
  });
  return [...activeFormats(state)].sort();
}

describe('inline formats', () => {
  it('wraps a selection and keeps it on the text', () => {
    assert.equal(apply('a {word} b', commands.bold), 'a **{word}** b');
    assert.equal(apply('a {word} b', commands.italic), 'a _{word}_ b');
    assert.equal(apply('a {word} b', commands.code), 'a `{word}` b');
    assert.equal(apply('a {word} b', commands.strike), 'a ~~{word}~~ b');
  });

  it('leaves surrounding whitespace outside the markers', () => {
    assert.equal(apply('a {word }b', commands.bold), 'a **{word}** b');
  });

  it('starts after a list marker or heading when the whole line is selected', () => {
    assert.equal(apply('{- fix light}', commands.bold), '- **{fix light}**');
    assert.equal(apply('{## Title}', commands.italic), '## _{Title}_');
  });

  it('unwraps when toggled again', () => {
    assert.equal(apply('a **{word}** b', commands.bold), 'a {word} b');
    assert.equal(apply('a **wo|rd** b', commands.bold), 'a wo|rd b');
    assert.equal(apply('a `co|de` b', commands.code), 'a co|de b');
  });

  it('inserts an empty pair at a cursor, and takes it back out', () => {
    assert.equal(apply('a |', commands.bold), 'a **|**');
    assert.equal(apply('a **|**', commands.bold), 'a |');
  });
});

describe('block formats', () => {
  it('turns a line into a list and back', () => {
    assert.equal(apply('item|', commands.bullet), '- item|');
    assert.equal(apply('- item|', commands.bullet), 'item|');
    assert.equal(apply('|', commands.task), '- [ ] |');
  });

  it('switches between list kinds', () => {
    assert.equal(apply('- item|', commands.ordered), '1. item|');
    assert.equal(apply('1. item|', commands.task), '- [ ] item|');
    assert.equal(apply('- [x] item|', commands.bullet), '- item|');
  });

  it('keeps the cursor after an inserted marker', () => {
    assert.equal(apply('|item', commands.bullet), '- |item');
  });

  it('numbers a multi-line selection, skipping blank lines', () => {
    assert.equal(apply('{a\n\nb\nc}', commands.ordered), '1. {a\n\n2. b\n3. c}');
  });

  it('continues numbering from the item above', () => {
    assert.equal(apply('1. a\n2. b\nc|', commands.ordered), '1. a\n2. b\n3. c|');
  });

  it('keeps indentation', () => {
    assert.equal(apply('- a\n   b|', commands.bullet), '- a\n   - b|');
  });

  it('toggles a heading and a quote', () => {
    assert.equal(apply('Title|', commands.heading), '## Title|');
    assert.equal(apply('## Title|', commands.heading), 'Title|');
    assert.equal(apply('- item|', commands.quote), '> - item|');
    assert.equal(apply('> - item|', commands.quote), '- item|');
  });
});

describe('indentList', () => {
  it('nests under the sibling above, at its content column', () => {
    assert.equal(apply('1. Bathroom\n2. dimmer|', commands.indent), '1. Bathroom\n   2. dimmer|');
    assert.equal(apply('- a\n- b|', commands.indent), '- a\n  - b|');
    assert.equal(apply('- [ ] a\n- [ ] b|', commands.indent), '- [ ] a\n  - [ ] b|');
  });

  it('does nothing without a sibling to nest under', () => {
    assert.equal(apply('- a|', commands.indent), '- a|');
    assert.equal(apply('- a\n  - b|', commands.indent), '- a\n  - b|');
  });

  it('outdents to the parent level', () => {
    assert.equal(apply('1. a\n   - b|', commands.outdent), '1. a\n- b|');
    assert.equal(apply('- a\n  - b\n    - c|', commands.outdent), '- a\n  - b\n  - c|');
  });

  it('returns null off a list, so Tab falls through', () => {
    assert.equal(apply('plain|', commands.indent), null);
  });
});

describe('insertLink', () => {
  it('wraps the selection and puts the cursor in the url', () => {
    assert.equal(apply('{site}', commands.link), '[site](|)');
    assert.equal(apply('|', commands.link), '[|]()');
  });
});

describe('activeFormats', () => {
  it('reports the line kind and the inline formats around the cursor', () => {
    assert.deepEqual(active('- [ ] a **b|c**'), ['bold', 'task']);
    assert.deepEqual(active('> 1. a _b|_'), ['italic', 'ordered', 'quote']);
    assert.deepEqual(active('plain|'), []);
  });
});
