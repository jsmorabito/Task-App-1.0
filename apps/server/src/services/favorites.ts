import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema, type Executor } from '../db';
import { NotFoundError } from './errors';
import { resolveIssueRef } from './issues';
import type { PersonScope, Scope } from './scope';
import { inWorkspace, ofPerson } from './scoped';

const { favorites, favoriteFolders, issues, projects, initiatives, teams, workflowStates } = schema;

/**
 * The sidebar's Favorites (Linear's): issues, projects, initiatives and teams, each person's own.
 * Deleting the thing removes its favorite (FK cascade); a trashed issue's favorite is hidden until
 * it is restored. Favorites can sit in folders (one level deep); top-level folders and top-level
 * favorites share one order.
 */

export const favoriteKind = z.enum(['issue', 'project', 'initiative', 'team']);
export type FavoriteKind = z.infer<typeof favoriteKind>;

/** `id` is the target's uuid; an issue may also be given by identifier (TSK-12). */
export const favoriteTarget = z.object({ kind: favoriteKind, id: z.string().min(1) });
export type FavoriteTarget = z.infer<typeof favoriteTarget>;

type Common = {
  id: string;
  targetId: string;
  name: string;
  folderId: string | null;
  sortOrder: number;
};
export type Favorite =
  | (Common & {
      kind: 'issue';
      identifier: string;
      stateType: (typeof schema.stateType.enumValues)[number];
    })
  | (Common & { kind: 'project'; status: (typeof schema.projectStatus.enumValues)[number] })
  | (Common & { kind: 'initiative'; status: (typeof schema.initiativeStatus.enumValues)[number] })
  | (Common & { kind: 'team'; key: string; icon: string | null });

const column = {
  issue: favorites.issueId,
  project: favorites.projectId,
  initiative: favorites.initiativeId,
  team: favorites.teamId,
} as const;

const key = {
  issue: 'issueId',
  project: 'projectId',
  initiative: 'initiativeId',
  team: 'teamId',
} as const;

async function targetId({ kind, id }: FavoriteTarget, scope: Scope) {
  if (kind === 'issue') return resolveIssueRef(id, scope);
  if (z.uuid().safeParse(id).success) {
    const table = { project: projects, initiative: initiatives, team: teams }[kind];
    const [row] = await db
      .select({ id: table.id })
      .from(table)
      .where(and(eq(table.id, id), inWorkspace(table, scope)));
    if (row) return row.id;
  }
  throw new NotFoundError(`No ${kind} ${id}`);
}

export type FavoriteFolder = { id: string; name: string; sortOrder: number };

/**
 * The folders and every favorite (with what the sidebar needs to draw it), each in order. A
 * favorite's `folderId` puts it in a folder; the top level interleaves folders and favorites by
 * `sortOrder`.
 */
export async function listFavorites(who: PersonScope): Promise<{
  folders: FavoriteFolder[];
  favorites: Favorite[];
}> {
  const folders = await db
    .select({
      id: favoriteFolders.id,
      name: favoriteFolders.name,
      sortOrder: favoriteFolders.sortOrder,
    })
    .from(favoriteFolders)
    .where(ofPerson(favoriteFolders, who))
    .orderBy(asc(favoriteFolders.sortOrder), asc(favoriteFolders.createdAt));
  const rows = await db
    .select({
      id: favorites.id,
      folderId: favorites.folderId,
      sortOrder: favorites.sortOrder,
      issueId: favorites.issueId,
      projectId: favorites.projectId,
      initiativeId: favorites.initiativeId,
      teamId: favorites.teamId,
      issueTitle: issues.title,
      issueNumber: issues.number,
      issueTeamKey: sql<string | null>`issue_team.key`,
      issueStateType: workflowStates.type,
      issueDeletedAt: issues.deletedAt,
      projectName: projects.name,
      projectStatus: projects.status,
      projectDeletedAt: projects.deletedAt,
      initiativeName: initiatives.name,
      initiativeStatus: initiatives.status,
      teamName: teams.name,
      teamKey: teams.key,
      teamIcon: teams.icon,
    })
    .from(favorites)
    .leftJoin(issues, eq(issues.id, favorites.issueId))
    .leftJoin(sql`teams as issue_team`, sql`issue_team.id = ${issues.teamId}`)
    .leftJoin(workflowStates, eq(workflowStates.id, issues.stateId))
    .leftJoin(projects, eq(projects.id, favorites.projectId))
    .leftJoin(initiatives, eq(initiatives.id, favorites.initiativeId))
    .leftJoin(teams, eq(teams.id, favorites.teamId))
    .where(ofPerson(favorites, who))
    .orderBy(asc(favorites.sortOrder), asc(favorites.createdAt));

  const list = rows.flatMap((r): Favorite[] => {
    const base = { id: r.id, folderId: r.folderId, sortOrder: r.sortOrder };
    if (r.issueId) {
      if (r.issueDeletedAt) return [];
      return [
        {
          ...base,
          kind: 'issue',
          targetId: r.issueId,
          identifier: `${r.issueTeamKey}-${r.issueNumber}`,
          name: r.issueTitle!,
          stateType: r.issueStateType!,
        },
      ];
    }
    if (r.projectId) {
      if (r.projectDeletedAt) return [];
      return [
        {
          ...base,
          kind: 'project',
          targetId: r.projectId,
          name: r.projectName!,
          status: r.projectStatus!,
        },
      ];
    }
    if (r.initiativeId) {
      return [
        {
          ...base,
          kind: 'initiative',
          targetId: r.initiativeId,
          name: r.initiativeName!,
          status: r.initiativeStatus!,
        },
      ];
    }
    return [
      {
        ...base,
        kind: 'team',
        targetId: r.teamId!,
        name: r.teamName!,
        key: r.teamKey!,
        icon: r.teamIcon,
      },
    ];
  });
  return { folders, favorites: list };
}

/** The next `sort_order` at the top level, where folders and unfiled favorites share one order. */
const nextTopLevel = (who: PersonScope) => sql`(select greatest(
  (select coalesce(max(${favorites.sortOrder}), 0) from ${favorites} where ${favorites.folderId} is null and ${ofPerson(favorites, who)}),
  (select coalesce(max(${favoriteFolders.sortOrder}), 0) from ${favoriteFolders} where ${ofPerson(favoriteFolders, who)})
) + 1)`;

const nextInFolder = (folderId: string) =>
  sql`(select coalesce(max(${favorites.sortOrder}), 0) + 1 from ${favorites} where ${favorites.folderId} = ${folderId})`;

/** Favorite it (last in the list). Favoriting it again is a no-op. */
export async function addFavorite(target: FavoriteTarget, who: PersonScope) {
  const id = await targetId(target, who);
  try {
    await db
      .insert(favorites)
      .values({
        workspaceId: who.workspaceId,
        userId: who.userId,
        [key[target.kind]]: id,
        sortOrder: nextTopLevel(who),
      })
      .onConflictDoNothing();
  } catch (err) {
    // 23503: the project/initiative/team doesn't exist.
    if (
      (err as { cause?: { code?: string } }).cause?.code === '23503' ||
      (err as { code?: string }).code === '23503'
    ) {
      throw new NotFoundError(`No ${target.kind} ${target.id}`);
    }
    throw err;
  }
}

export async function removeFavorite(target: FavoriteTarget, who: PersonScope) {
  const id = target.kind === 'issue' ? await resolveIssueRef(target.id, who) : target.id;
  await db.delete(favorites).where(and(eq(column[target.kind], id), ofPerson(favorites, who)));
}

export const folderName = z.string().trim().min(1).max(100);

async function folderExists(ex: Executor, id: string, who: PersonScope) {
  const [row] = await ex
    .select({ id: favoriteFolders.id })
    .from(favoriteFolders)
    .where(and(eq(favoriteFolders.id, id), ofPerson(favoriteFolders, who)));
  if (!row) throw new NotFoundError('No such folder');
}

/** A new folder, last at the top level. */
export async function createFolder(name: string, who: PersonScope) {
  const [row] = await db
    .insert(favoriteFolders)
    .values({
      workspaceId: who.workspaceId,
      userId: who.userId,
      name,
      sortOrder: nextTopLevel(who),
    })
    .returning({ id: favoriteFolders.id, name: favoriteFolders.name });
  return row!;
}

export async function renameFolder(id: string, name: string, who: PersonScope) {
  const [row] = await db
    .update(favoriteFolders)
    .set({ name })
    .where(and(eq(favoriteFolders.id, id), ofPerson(favoriteFolders, who)))
    .returning({ id: favoriteFolders.id });
  if (!row) throw new NotFoundError('No such folder');
}

/** Delete a folder; its favorites stay, moved to the top level where the folder was. */
export async function deleteFolder(id: string, who: PersonScope) {
  await db.transaction(async (tx) => {
    await folderExists(tx, id, who);
    const children = await tx
      .select({ id: favorites.id })
      .from(favorites)
      .where(eq(favorites.folderId, id))
      .orderBy(asc(favorites.sortOrder), asc(favorites.createdAt));
    const top = await topLevel(tx, who);
    const at = top.findIndex((e) => e.type === 'folder' && e.id === id);
    top.splice(at, 1, ...children.map((c) => ({ type: 'favorite' as const, id: c.id })));
    await tx.update(favorites).set({ folderId: null }).where(eq(favorites.folderId, id));
    await tx.delete(favoriteFolders).where(eq(favoriteFolders.id, id));
    await numberTopLevel(tx, top, who);
  });
}

/** Move a favorite into a folder (`null` = the top level), last there. */
export async function moveFavorite(favoriteId: string, folderId: string | null, who: PersonScope) {
  await db.transaction(async (tx) => {
    if (folderId) await folderExists(tx, folderId, who);
    const [row] = await tx
      .update(favorites)
      .set({ folderId, sortOrder: folderId ? nextInFolder(folderId) : nextTopLevel(who) })
      .where(and(eq(favorites.id, favoriteId), ofPerson(favorites, who)))
      .returning({ id: favorites.id });
    if (!row) throw new NotFoundError('No such favorite');
  });
}

type TopEntry = { type: 'folder' | 'favorite'; id: string };

/** The top level in order: folders and unfiled favorites interleaved. */
async function topLevel(ex: Executor, who: PersonScope): Promise<TopEntry[]> {
  const folders = await ex
    .select({
      id: favoriteFolders.id,
      sortOrder: favoriteFolders.sortOrder,
      createdAt: favoriteFolders.createdAt,
    })
    .from(favoriteFolders)
    .where(ofPerson(favoriteFolders, who));
  const unfiled = await ex
    .select({ id: favorites.id, sortOrder: favorites.sortOrder, createdAt: favorites.createdAt })
    .from(favorites)
    .where(and(isNull(favorites.folderId), ofPerson(favorites, who)));
  return [
    ...folders.map((f) => ({ ...f, type: 'folder' as const })),
    ...unfiled.map((f) => ({ ...f, type: 'favorite' as const })),
  ]
    .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.getTime() - b.createdAt.getTime())
    .map(({ type, id }) => ({ type, id }));
}

async function numberTopLevel(ex: Executor, entries: TopEntry[], who: PersonScope) {
  for (const [i, e] of entries.entries()) {
    if (e.type === 'folder') {
      await ex
        .update(favoriteFolders)
        .set({ sortOrder: i + 1 })
        .where(and(eq(favoriteFolders.id, e.id), ofPerson(favoriteFolders, who)));
    } else {
      await ex
        .update(favorites)
        .set({ folderId: null, sortOrder: i + 1 })
        .where(and(eq(favorites.id, e.id), ofPerson(favorites, who)));
    }
  }
}

/**
 * The whole arrangement after a drag: the top level in order, each folder with its favorites in
 * order. Unknown ids are ignored; favorites not listed (a trashed issue's) keep their place.
 */
export const favoriteArrangement = z.array(
  z.discriminatedUnion('type', [
    z.object({ type: z.literal('favorite'), id: z.uuid() }),
    z.object({ type: z.literal('folder'), id: z.uuid(), children: z.array(z.uuid()) }),
  ]),
);

export async function arrangeFavorites(
  entries: z.infer<typeof favoriteArrangement>,
  who: PersonScope,
) {
  await db.transaction(async (tx) => {
    await numberTopLevel(tx, entries, who);
    for (const e of entries) {
      if (e.type !== 'folder') continue;
      for (const [i, id] of e.children.entries()) {
        // Only into a folder that exists (the FK would refuse anyway, as a 500).
        await tx
          .update(favorites)
          .set({ folderId: e.id, sortOrder: i + 1 })
          .where(
            and(
              eq(favorites.id, id),
              ofPerson(favorites, who),
              sql`exists (select 1 from ${favoriteFolders} where ${favoriteFolders.id} = ${e.id} and ${ofPerson(favoriteFolders, who)})`,
            ),
          );
      }
    }
  });
}
