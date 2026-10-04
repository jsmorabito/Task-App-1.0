import { and, asc, eq, ilike, sql } from 'drizzle-orm';
import { db, schema, type Executor } from '../db';
import { BadRequestError } from './errors';
import { detachInheritedLabels } from './labels';
import { nestingError, subtreeIds, treeOrder } from './team-tree';

const { teams, workflowStates } = schema;

const DEFAULT_STATES = [
  { name: 'Backlog', type: 'backlog', color: '#8a919e' },
  { name: 'Todo', type: 'unstarted', color: '#e6e8eb' },
  { name: 'In Progress', type: 'started', color: '#f5c542' },
  { name: 'Done', type: 'completed', color: '#5bd17a' },
  { name: 'Canceled', type: 'canceled', color: '#8a919e' },
] as const;

/** A lucide icon name in kebab case ("rocket", "flask-conical"); the web decides which it offers. */
function normalizeIcon(icon: string | null | undefined) {
  if (!icon) return null;
  if (!/^[a-z][a-z0-9-]{0,39}$/.test(icon)) throw new BadRequestError('Invalid team icon');
  return icon;
}

/** Serializes hierarchy changes, so two concurrent moves can't together form a cycle. */
const lockHierarchy = (tx: Executor) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtext('team-hierarchy'))`);

async function checkNesting(ex: Executor, id: string | undefined, parentId: string) {
  const all = await ex.select({ id: teams.id, parentId: teams.parentId }).from(teams);
  const error = nestingError(all, id, parentId);
  if (error) throw new BadRequestError(error);
}

export async function createTeam(input: {
  key: string;
  name: string;
  icon?: string | null;
  parentId?: string | null;
}) {
  const key = input.key.trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9]{0,4}$/.test(key)) {
    throw new BadRequestError('Team key must be 1-5 letters/digits and start with a letter');
  }
  const name = input.name.trim();
  if (!name) throw new BadRequestError('Team name is required');
  const icon = normalizeIcon(input.icon);
  return db.transaction(async (tx) => {
    const [taken] = await tx.select({ id: teams.id }).from(teams).where(eq(teams.key, key));
    if (taken) throw new BadRequestError(`Team key "${key}" is already in use`);
    const parentId = input.parentId ?? null;
    if (parentId) {
      await lockHierarchy(tx);
      await checkNesting(tx, undefined, parentId);
    }
    const [team] = await tx.insert(teams).values({ key, name, icon, parentId }).returning();
    await tx
      .insert(workflowStates)
      .values(DEFAULT_STATES.map((s, position) => ({ ...s, position, teamId: team!.id })));
    return team!;
  });
}

/**
 * Renames the team, changes its icon, or moves it. `parentId` nests the team under another
 * (Linear's "Team hierarchy"); null un-nests it. Its own sub-teams move with it. Labels its issues borrowed from teams that are no longer its ancestors
 * become its own copies (`detachInheritedLabels`).
 */
export async function updateTeam(input: {
  id: string;
  name?: string;
  icon?: string | null;
  parentId?: string | null;
}) {
  const patch: Partial<typeof teams.$inferInsert> = {};
  if (input.name !== undefined) {
    patch.name = input.name.trim();
    if (!patch.name) throw new BadRequestError('Team name is required');
  }
  if (input.icon !== undefined) patch.icon = normalizeIcon(input.icon);
  if (input.parentId !== undefined) patch.parentId = input.parentId;
  if (Object.keys(patch).length === 0) throw new BadRequestError('Nothing to update');
  return db.transaction(async (tx) => {
    if (input.parentId !== undefined) await lockHierarchy(tx);
    const [current] = await tx.select().from(teams).where(eq(teams.id, input.id));
    if (!current) throw new BadRequestError('Unknown team');
    if (input.parentId) await checkNesting(tx, input.id, input.parentId);
    const [team] = await tx.update(teams).set(patch).where(eq(teams.id, input.id)).returning();
    if (input.parentId !== undefined && input.parentId !== current.parentId) {
      const all = await tx.select({ id: teams.id, parentId: teams.parentId }).from(teams);
      await detachInheritedLabels(tx, subtreeIds(all, input.id));
    }
    return team!;
  });
}

/** Every team in hierarchy order — each followed by its sub-teams — with `depth` (0 = top level). */
export async function listTeams() {
  return treeOrder(await db.select().from(teams).orderBy(asc(teams.createdAt)));
}

/** Ids of the team `ref` names and all its sub-teams (a parent team's views include them). */
export async function teamSubtreeIds(ex: Executor, ref: { teamId?: string; teamKey?: string }) {
  const all = await ex
    .select({ id: teams.id, key: teams.key, parentId: teams.parentId })
    .from(teams);
  const root = ref.teamId
    ? all.find((t) => t.id === ref.teamId)
    : all.find((t) => t.key === ref.teamKey?.toUpperCase());
  return root ? subtreeIds(all, root.id) : [];
}

/** First-run: a fresh database gets one team so the app is usable immediately. */
export async function ensureDefaultTeam() {
  const [existing] = await db.select({ id: teams.id }).from(teams).limit(1);
  if (!existing) await createTeam({ key: 'TSK', name: 'Tasks' });
}

export async function resolveTeam(ex: Executor, ref: { teamId?: string; teamKey?: string }) {
  const where = ref.teamId
    ? eq(teams.id, ref.teamId)
    : ref.teamKey
      ? eq(teams.key, ref.teamKey.toUpperCase())
      : undefined;
  const [team] = await ex.select().from(teams).where(where).orderBy(asc(teams.createdAt)).limit(1);
  if (!team)
    throw new BadRequestError(ref.teamId || ref.teamKey ? 'Unknown team' : 'No teams exist');
  return team;
}

/** Resolve a state by id or name; with neither, the team's first "backlog" state (Backlog). */
export async function resolveState(
  ex: Executor,
  teamId: string,
  ref: { stateId?: string; state?: string },
) {
  const states = await ex
    .select()
    .from(workflowStates)
    .where(
      and(
        eq(workflowStates.teamId, teamId),
        ref.stateId
          ? eq(workflowStates.id, ref.stateId)
          : ref.state
            ? ilike(workflowStates.name, ref.state)
            : undefined,
      ),
    )
    .orderBy(asc(workflowStates.position));

  const state =
    ref.stateId || ref.state ? states[0] : (states.find((s) => s.type === 'backlog') ?? states[0]);
  if (!state)
    throw new BadRequestError(`Unknown status "${ref.stateId ?? ref.state}" for this team`);
  return state;
}
