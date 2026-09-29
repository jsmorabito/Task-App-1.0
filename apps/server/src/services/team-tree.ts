// Pure helpers for the team hierarchy (Linear's sub-teams). Teams are few, so the services load
// them all and walk the tree in code rather than with recursive SQL.

/** Linear's limit: a hierarchy is at most five teams deep (a top-level team is level 1). */
export const MAX_TEAM_DEPTH = 5;

type Node = { id: string; parentId: string | null };

/** The team and its ancestors, nearest first: [team, parent, grandparent, …]. */
export function ancestry<T extends Node>(teams: T[], id: string): T[] {
  const byId = new Map(teams.map((t) => [t.id, t]));
  const chain: T[] = [];
  for (let t = byId.get(id); t && !chain.includes(t); t = byId.get(t.parentId ?? '')) chain.push(t);
  return chain;
}

/** Ids of the team and every team nested under it, at any depth. */
export function subtreeIds(teams: Node[], id: string): string[] {
  const ids = [id];
  for (let i = 0; i < ids.length; i++) {
    for (const t of teams) if (t.parentId === ids[i] && !ids.includes(t.id)) ids.push(t.id);
  }
  return ids;
}

/** Levels in the subtree under `id`, counting the team itself (a leaf is 1). */
function height(teams: Node[], id: string, seen = new Set<string>()): number {
  seen.add(id);
  const children = teams.filter((t) => t.parentId === id && !seen.has(t.id));
  return 1 + Math.max(0, ...children.map((c) => height(teams, c.id, seen)));
}

/**
 * Why `id` can't be nested under `parentId`, or null if it can. `id` may be undefined for a team
 * that doesn't exist yet. Rejects a cycle (a team under itself or under its own sub-team) and a
 * hierarchy deeper than MAX_TEAM_DEPTH.
 */
export function nestingError(teams: Node[], id: string | undefined, parentId: string) {
  if (!teams.some((t) => t.id === parentId)) return 'Unknown parent team';
  if (id && subtreeIds(teams, id).includes(parentId)) {
    return parentId === id
      ? "A team can't be its own parent"
      : "A team can't be nested under one of its own sub-teams";
  }
  const depth = ancestry(teams, parentId).length + (id ? height(teams, id) : 1);
  if (depth > MAX_TEAM_DEPTH) return `Teams can be nested at most ${MAX_TEAM_DEPTH} levels deep`;
  return null;
}

/**
 * Depth-first order (each team followed by its sub-teams), siblings keeping their input order,
 * with `depth` (0 = top level). A team whose parent is missing is treated as top level.
 */
export function treeOrder<T extends Node>(teams: T[]): (T & { depth: number })[] {
  const ids = new Set(teams.map((t) => t.id));
  const out: (T & { depth: number })[] = [];
  const visit = (parentId: string | null, depth: number) => {
    for (const t of teams) {
      const parent = t.parentId && ids.has(t.parentId) ? t.parentId : null;
      if (parent !== parentId || out.some((o) => o.id === t.id)) continue;
      out.push({ ...t, depth });
      visit(t.id, depth + 1);
    }
  };
  visit(null, 0);
  return out;
}
