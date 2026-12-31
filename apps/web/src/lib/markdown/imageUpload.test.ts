import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EditorState, type TransactionSpec } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { addImages, imageUploads, insertReferences, pendingUploads } from './imageUpload';

/** The text after inserting at `|`, with the cursor (which was there) shown as `|`. */
function insert(marked: string, references = ['![a](1)']) {
  const pos = marked.indexOf('|');
  const state = EditorState.create({ doc: marked.replace('|', ''), selection: { anchor: pos } });
  const next = state.update(insertReferences(state, pos, pos, references)).state;
  const text = next.doc.toString();
  const { head } = next.selection.main;
  return `${text.slice(0, head)}|${text.slice(head)}`;
}

test('images get lines of their own, and the cursor goes after them', () => {
  assert.equal(insert('|'), '![a](1)\n|');
  assert.equal(insert('text|'), 'text\n![a](1)\n|');
  assert.equal(insert('one |two'), 'one \n![a](1)\n|two');
  assert.equal(insert('one\n|\ntwo'), 'one\n![a](1)\n|two');
  assert.equal(insert('one|\ntwo'), 'one\n![a](1)\n|two');
  assert.equal(insert('x|', ['![a](1)', '![b](2)']), 'x\n![a](1)\n![b](2)\n|');
});

test('a cursor elsewhere stays where it is', () => {
  const state = EditorState.create({ doc: 'one\ntwo', selection: { anchor: 1 } });
  const next = state.update(insertReferences(state, 7, 7, ['![a](1)'])).state;
  assert.equal(next.doc.toString(), 'one\ntwo\n![a](1)\n');
  assert.equal(next.selection.main.head, 1);
});

/** Enough of a view for `addImages`: a state and where its uploads are. */
function editor(doc: string, upload: (file: File) => Promise<string>) {
  const errors: string[] = [];
  const view = {
    dom: { isConnected: true },
    state: EditorState.create({
      doc,
      extensions: imageUploads({ upload, onError: (m) => errors.push(m), onUploading() {} }),
    }),
    dispatch(spec: TransactionSpec) {
      this.state = this.state.update(spec).state;
    },
  };
  return { view, errors, asView: view as unknown as EditorView };
}
const file = (name: string) => new File(['x'], name, { type: 'image/png' });

test('an upload is not in the text until it is done, and lands where it was started', async () => {
  const waiting = new Map<string, (ref: string) => void>();
  const { view, asView } = editor('start end', (f) => new Promise((r) => waiting.set(f.name, r)));
  const done = addImages(asView, [file('1'), file('2')], 5);
  assert.equal(view.state.doc.toString(), 'start end');
  assert.equal(view.state.field(pendingUploads).length, 1);
  view.dispatch({ changes: { from: 0, insert: 'typed ' } });
  // The second finishes first; they still go in as picked.
  waiting.get('2')!('![2](/2)');
  waiting.get('1')!('![1](/1)');
  await done;
  assert.equal(view.state.doc.toString(), 'typed start\n![1](/1)\n![2](/2)\n end');
  assert.equal(view.state.field(pendingUploads).length, 0);
});

test('deleting all the text meanwhile doesn’t lose the image', async () => {
  let finish = (_ref: string) => {};
  const { view, asView } = editor('some text', () => new Promise((r) => (finish = r)));
  const done = addImages(asView, [file('1')], 4);
  view.dispatch({ changes: { from: 0, to: 9 } });
  finish('![1](/1)');
  await done;
  assert.equal(view.state.doc.toString(), '![1](/1)\n');
});

test('a failed upload leaves the text alone and says why; the others still go in', async () => {
  const refuse = async (f: File) => {
    if (f.name === 'ok') return '![ok](/ok)';
    throw new Error('Too big');
  };
  const all = editor('text', refuse);
  await addImages(all.asView, [file('a'), file('b')], 4);
  assert.equal(all.view.state.doc.toString(), 'text');
  assert.deepEqual(all.errors, ['Too big']);
  assert.equal(all.view.state.field(pendingUploads).length, 0);

  const some = editor('', refuse);
  await addImages(some.asView, [file('a'), file('ok')], 0);
  assert.equal(some.view.state.doc.toString(), '![ok](/ok)\n');
  assert.deepEqual(some.errors, ['Too big']);
});

test('leaving the page meanwhile is said, not silent', async () => {
  const { view, asView, errors } = editor('text', async () => '![a](/a)');
  const done = addImages(asView, [file('a')], 4);
  view.dom.isConnected = false;
  await done;
  assert.equal(view.state.doc.toString(), 'text');
  assert.equal(errors.length, 1);
});

test('pasting over selected text replaces it, but only once the image is in', async () => {
  let finish = (_ref: string) => {};
  const slow = () => new Promise<string>((r) => (finish = r));
  const ok = editor('one two three', slow);
  ok.view.dispatch({ selection: { anchor: 4, head: 7 } });
  let done = addImages(ok.asView, [file('a')], 4, 7);
  assert.equal(ok.view.state.doc.toString(), 'one two three');
  // Typing on goes after the selected text, not over it.
  const { head, empty } = ok.view.state.selection.main;
  assert.ok(empty && head === 7);
  ok.view.dispatch({ changes: { from: 7, insert: '!' }, selection: { anchor: 8 } });
  finish('![a](/a)');
  await done;
  assert.equal(ok.view.state.doc.toString(), 'one \n![a](/a)\n! three');

  // Edited meanwhile: nothing of it is thrown away.
  const edited = editor('one two three', slow);
  done = addImages(edited.asView, [file('a')], 4, 7);
  edited.view.dispatch({ changes: { from: 5, insert: 'X' } });
  finish('![a](/a)');
  await done;
  assert.equal(edited.view.state.doc.toString(), 'one tXwo\n![a](/a)\n three');
});

test('a failed upload leaves the selected text in place', async () => {
  const { view, asView, errors } = editor('one two three', async () => {
    throw new Error('Offline');
  });
  await addImages(asView, [file('a')], 4, 7);
  assert.equal(view.state.doc.toString(), 'one two three');
  assert.equal(errors.length, 1);
});
