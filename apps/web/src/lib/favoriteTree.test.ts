import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { applyArrangement, buildTree, drop, flatten, project } from './favoriteTree';

const fav = (id: string, folderId: string | null, sortOrder: number) => ({
  id,
  folderId,
  sortOrder,
});
const folder = (id: string, sortOrder: number) => ({ id, sortOrder });

// a, [F: x, y], b, [G: (empty)]
const folders = [folder('F', 2), folder('G', 4)];
const favorites = [fav('a', null, 1), fav('x', 'F', 1), fav('y', 'F', 2), fav('b', null, 3)];
const tree = buildTree(folders, favorites);
const none = new Set<string>();
const ids = (rows: { id: string }[]) => rows.map((r) => r.id);

describe('buildTree / flatten', () => {
  it('interleaves folders and unfiled favorites by sortOrder', () => {
    assert.deepEqual(ids(tree), ['a', 'F', 'b', 'G']);
    assert.deepEqual(ids(flatten(tree, none)), ['a', 'F', 'x', 'y', 'b', 'G']);
  });
  it("hides a collapsed folder's favorites", () => {
    assert.deepEqual(ids(flatten(tree, new Set(['F']))), ['a', 'F', 'b', 'G']);
  });
  it('puts a favorite of a missing folder at the top level', () => {
    assert.deepEqual(ids(buildTree([], [fav('x', 'gone', 1)])), ['x']);
  });
});

describe('project', () => {
  const rows = flatten(tree, none);
  it('between two favorites of a folder is in the folder', () => {
    assert.deepEqual(project(rows, 'a', 'x', 0, 16), { depth: 1, parentId: 'F' });
  });
  it('after the last favorite of a folder: in it, unless dragged left', () => {
    assert.deepEqual(project(rows, 'b', 'b', 0, 16), { depth: 0, parentId: null });
    assert.deepEqual(project(rows, 'b', 'b', 20, 16), { depth: 1, parentId: 'F' });
    assert.deepEqual(project(rows, 'y', 'y', -20, 16), { depth: 0, parentId: null });
  });
  it('right below a folder header: into it only by dragging right, when it is empty', () => {
    assert.deepEqual(project(rows, 'b', 'G', 0, 16), { depth: 0, parentId: null });
    assert.deepEqual(project(rows, 'b', 'G', 20, 16), { depth: 1, parentId: 'G' });
  });
  it('the first row is always top level', () => {
    assert.deepEqual(project(rows, 'x', 'a', 40, 16), { depth: 0, parentId: null });
  });
});

describe('drop', () => {
  it('moves a favorite into a folder', () => {
    assert.deepEqual(drop(tree, none, 'a', 'x', 0, 16), [
      { type: 'folder', id: 'F', children: ['x', 'a', 'y'] },
      { type: 'favorite', id: 'b' },
      { type: 'folder', id: 'G', children: [] },
    ]);
  });
  it('moves a favorite out of a folder', () => {
    assert.deepEqual(drop(tree, none, 'x', 'a', 0, 16), [
      { type: 'favorite', id: 'x' },
      { type: 'favorite', id: 'a' },
      { type: 'folder', id: 'F', children: ['y'] },
      { type: 'favorite', id: 'b' },
      { type: 'folder', id: 'G', children: [] },
    ]);
  });
  it('appends to a collapsed folder and keeps its hidden favorites', () => {
    assert.deepEqual(drop(tree, new Set(['F']), 'b', 'b', 20, 16), [
      { type: 'favorite', id: 'a' },
      { type: 'folder', id: 'F', children: ['x', 'y', 'b'] },
      { type: 'folder', id: 'G', children: [] },
    ]);
  });
  it('drags a folder with its favorites, never into another folder', () => {
    // G dropped onto x (inside F) lands after F's favorites.
    assert.deepEqual(drop(tree, none, 'G', 'x', 0, 16), [
      { type: 'favorite', id: 'a' },
      { type: 'folder', id: 'F', children: ['x', 'y'] },
      { type: 'folder', id: 'G', children: [] },
      { type: 'favorite', id: 'b' },
    ]);
    assert.deepEqual(drop(tree, none, 'F', 'a', 0, 16), [
      { type: 'folder', id: 'F', children: ['x', 'y'] },
      { type: 'favorite', id: 'a' },
      { type: 'favorite', id: 'b' },
      { type: 'folder', id: 'G', children: [] },
    ]);
  });
});

describe('applyArrangement', () => {
  it('round-trips through buildTree', () => {
    const next = applyArrangement({ folders, favorites }, drop(tree, none, 'a', 'x', 0, 16));
    const rebuilt = buildTree(next.folders, next.favorites);
    assert.deepEqual(ids(flatten(rebuilt, none)), ['F', 'x', 'a', 'y', 'b', 'G']);
  });
});
