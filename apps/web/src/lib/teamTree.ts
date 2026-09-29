// The team hierarchy on the client. `team.list` already returns teams in tree order with `depth`;
// this only works out which teams may become a team's parent. The server has the final say
// (`services/team-tree.ts`); this mirrors it so the picker doesn't offer a move it would reject.

export const MAX_TEAM_DEPTH = 5;

type Node = { id: string; parentId: string | null; depth: number };

/** Ids of the team and every team nested under it. */
export function subtreeIds(teams: Node[], id: string) {
  const ids = [id];
  for (let i = 0; i < ids.length; i++) {
    for (const t of teams) if (t.parentId === ids[i] && !ids.includes(t.id)) ids.push(t.id);
  }
  return ids;
}

/**
 * Teams that `id` (or, undefined, a team being created) can be nested under: not itself or one of
 * its sub-teams, and not so deep that the hierarchy would pass five levels.
 */
export function eligibleParents<T extends Node>(teams: T[], id?: string): T[] {
  const subtree = id ? subtreeIds(teams, id) : [];
  const byId = new Map(teams.map((t) => [t.id, t]));
  const levels = id
    ? 1 + Math.max(...subtree.map((s) => byId.get(s)!.depth)) - byId.get(id)!.depth
    : 1;
  return teams.filter((t) => !subtree.includes(t.id) && t.depth + 1 + levels <= MAX_TEAM_DEPTH);
}
