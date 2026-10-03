/**
 * Favorites with folders, as the sidebar draws and drags them. Pure (unit-tested in
 * `favoriteTree.test.ts`); `SidebarFavorites` does the rendering.
 *
 * Folders are one level deep. The top level interleaves folders and unfiled favorites by
 * `sortOrder`; inside a folder, its favorites are ordered by their own `sortOrder`.
 */

type Fav = { id: string; folderId: string | null; sortOrder: number };
type Folder = { id: string; sortOrder: number };

export type TreeEntry<F extends Fav, D extends Folder> =
  | { type: 'favorite'; id: string; favorite: F }
  | { type: 'folder'; id: string; folder: D; children: F[] };

export function buildTree<F extends Fav, D extends Folder>(
  folders: D[],
  favorites: F[],
): TreeEntry<F, D>[] {
  const known = new Set(folders.map((d) => d.id));
  const inFolder = (f: F) => f.folderId !== null && known.has(f.folderId);
  const byOrder = (a: { sortOrder: number }, b: { sortOrder: number }) => a.sortOrder - b.sortOrder;
  const top = [
    ...folders.map((folder) => ({
      sortOrder: folder.sortOrder,
      entry: {
        type: 'folder' as const,
        id: folder.id,
        folder,
        children: favorites.filter((f) => inFolder(f) && f.folderId === folder.id).sort(byOrder),
      },
    })),
    ...favorites
      .filter((f) => !inFolder(f))
      .map((favorite) => ({
        sortOrder: favorite.sortOrder,
        entry: { type: 'favorite' as const, id: favorite.id, favorite },
      })),
  ];
  // Stable: ties keep folders first, each list in the server's order.
  return top.sort(byOrder).map((t) => t.entry);
}

/** One visible sidebar row. A collapsed folder's favorites are not rows. */
export type Row = {
  id: string;
  type: 'favorite' | 'folder';
  depth: 0 | 1;
  /** The folder a depth-1 favorite is in. */
  parentId: string | null;
};

export function flatten(tree: TreeEntry<Fav, Folder>[], collapsed: ReadonlySet<string>): Row[] {
  return tree.flatMap((e): Row[] =>
    e.type === 'favorite'
      ? [{ id: e.id, type: 'favorite', depth: 0, parentId: null }]
      : [
          { id: e.id, type: 'folder', depth: 0, parentId: null },
          ...(collapsed.has(e.id)
            ? []
            : e.children.map((c) => ({
                id: c.id,
                type: 'favorite' as const,
                depth: 1 as const,
                parentId: e.id,
              }))),
        ],
  );
}

function arrayMove<T>(list: T[], from: number, to: number) {
  const next = list.slice();
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

/**
 * Where a dragged row would land: dropped at `overId`'s position, indented by how far it was dragged
 * sideways (`dx`, one level per `indent` px), within what its neighbors allow — a favorite between
 * two favorites of a folder is in that folder; right below a folder (or one of its favorites) it may
 * go either way. Folders always stay at the top level.
 */
export function project(
  rows: Row[],
  activeId: string,
  overId: string,
  dx: number,
  indent: number,
): { depth: 0 | 1; parentId: string | null } {
  const from = rows.findIndex((r) => r.id === activeId);
  const to = rows.findIndex((r) => r.id === overId);
  if (from < 0 || to < 0) return { depth: 0, parentId: null };
  const moved = arrayMove(rows, from, to);
  if (moved[to]!.type === 'folder') return { depth: 0, parentId: null };
  const prev = moved[to - 1];
  const next = moved[to + 1];
  const max = !prev ? 0 : prev.type === 'folder' ? 1 : prev.depth;
  const min = next?.depth === 1 ? 1 : 0;
  const wanted = rows[from]!.depth + Math.round(dx / indent);
  const depth = Math.min(max, Math.max(min, wanted)) as 0 | 1;
  if (depth === 0 || !prev) return { depth: 0, parentId: null };
  return { depth, parentId: prev.type === 'folder' ? prev.id : prev.parentId };
}

export type Arrangement = (
  { type: 'favorite'; id: string } | { type: 'folder'; id: string; children: string[] }
)[];

/** The current arrangement, as `favorite.arrange` takes it. */
export function arrangementOf(tree: TreeEntry<Fav, Folder>[]): Arrangement {
  return tree.map((e) =>
    e.type === 'favorite'
      ? { type: 'favorite', id: e.id }
      : { type: 'folder', id: e.id, children: e.children.map((c) => c.id) },
  );
}

/**
 * The arrangement after dropping `activeId` at `overId` (dragged `dx` px sideways). While a folder is
 * dragged its favorites travel with it, so it is dropped as a collapsed block, and never between two
 * favorites of another folder (it lands after them). A favorite dropped into a collapsed folder goes
 * last in it.
 */
export function drop(
  tree: TreeEntry<Fav, Folder>[],
  collapsed: ReadonlySet<string>,
  activeId: string,
  overId: string,
  dx: number,
  indent: number,
): Arrangement {
  const draggingFolder = tree.some((e) => e.type === 'folder' && e.id === activeId);
  const hidden = draggingFolder ? new Set([...collapsed, activeId]) : collapsed;
  const rows = flatten(tree, hidden);
  const from = rows.findIndex((r) => r.id === activeId);
  let to = rows.findIndex((r) => r.id === overId);
  if (from < 0 || to < 0) return arrangementOf(tree);

  const { depth, parentId } = project(rows, activeId, overId, dx, indent);
  const moved = arrayMove(rows, from, to);
  moved[to] = { ...moved[to]!, depth, parentId };
  if (draggingFolder) {
    while (moved[to + 1]?.depth === 1) {
      [moved[to], moved[to + 1]] = [moved[to + 1]!, moved[to]!];
      to++;
    }
  }

  const childrenOf = new Map(
    tree.flatMap((e) => (e.type === 'folder' ? [[e.id, e.children.map((c) => c.id)]] : [])),
  );
  const out: Arrangement = [];
  const folders = new Map<string, string[]>();
  for (const row of moved) {
    if (row.type === 'folder') {
      // A folder that isn't showing its favorites keeps them, in order.
      const children = hidden.has(row.id)
        ? (childrenOf.get(row.id) ?? []).filter((id) => id !== activeId)
        : [];
      folders.set(row.id, children);
      out.push({ type: 'folder', id: row.id, children });
    } else if (row.depth === 0 || !row.parentId || !folders.has(row.parentId)) {
      out.push({ type: 'favorite', id: row.id });
    } else {
      folders.get(row.parentId)!.push(row.id);
    }
  }
  return out;
}

/** The list as `favorite.list` will return it after `arrangement` is saved (the optimistic update). */
export function applyArrangement<F extends Fav, D extends Folder>(
  data: { folders: D[]; favorites: F[] },
  arrangement: Arrangement,
): { folders: D[]; favorites: F[] } {
  const folderOrder = new Map<string, number>();
  const favoritePlace = new Map<string, { folderId: string | null; sortOrder: number }>();
  arrangement.forEach((e, i) => {
    if (e.type === 'folder') {
      folderOrder.set(e.id, i + 1);
      e.children.forEach((id, j) => favoritePlace.set(id, { folderId: e.id, sortOrder: j + 1 }));
    } else {
      favoritePlace.set(e.id, { folderId: null, sortOrder: i + 1 });
    }
  });
  return {
    folders: data.folders.map((d) => ({ ...d, sortOrder: folderOrder.get(d.id) ?? d.sortOrder })),
    favorites: data.favorites.map((f) => ({ ...f, ...favoritePlace.get(f.id) })),
  };
}
