import { asc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '../db';
import { NotFoundError } from './errors';
import { resolveIssueRef } from './issues';

const { favorites, issues, projects, initiatives, teams, workflowStates } = schema;

/**
 * The sidebar's Favorites (Linear's): issues, projects, initiatives and teams, pinned by the owner.
 * Deleting the thing removes its favorite (FK cascade); a trashed issue's favorite is hidden until
 * it is restored.
 */

export const favoriteKind = z.enum(['issue', 'project', 'initiative', 'team']);
export type FavoriteKind = z.infer<typeof favoriteKind>;

/** `id` is the target's uuid; an issue may also be given by identifier (TSK-12). */
export const favoriteTarget = z.object({ kind: favoriteKind, id: z.string().min(1) });
export type FavoriteTarget = z.infer<typeof favoriteTarget>;

type Common = { id: string; targetId: string; name: string };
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

async function targetId({ kind, id }: FavoriteTarget) {
  if (kind === 'issue') return resolveIssueRef(id);
  if (!z.uuid().safeParse(id).success) throw new NotFoundError(`No ${kind} ${id}`);
  return id;
}

/** Every favorite, in sidebar order, with what the sidebar needs to draw it. */
export async function listFavorites(): Promise<Favorite[]> {
  const rows = await db
    .select({
      id: favorites.id,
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
    .orderBy(asc(favorites.sortOrder), asc(favorites.createdAt));

  return rows.flatMap((r): Favorite[] => {
    const base = { id: r.id };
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
}

/** Favorite it (last in the list). Favoriting it again is a no-op. */
export async function addFavorite(target: FavoriteTarget) {
  const id = await targetId(target);
  try {
    await db
      .insert(favorites)
      .values({
        [key[target.kind]]: id,
        sortOrder: sql`(select coalesce(max(${favorites.sortOrder}), 0) + 1 from ${favorites})`,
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

export async function removeFavorite(target: FavoriteTarget) {
  const id = target.kind === 'issue' ? await resolveIssueRef(target.id) : target.id;
  await db.delete(favorites).where(eq(column[target.kind], id));
}

/** The favorites' new order, as the full list of favorite ids (unknown ids are ignored). */
export async function reorderFavorites(ids: string[]) {
  await db.transaction(async (tx) => {
    for (const [i, id] of ids.entries()) {
      await tx
        .update(favorites)
        .set({ sortOrder: i + 1 })
        .where(eq(favorites.id, id));
    }
  });
}

