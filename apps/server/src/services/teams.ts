import { and, asc, eq, ilike, sql } from 'drizzle-orm';
import { db, schema, type Executor } from '../db';
import type { Actor } from './actor';
import { BadRequestError } from './errors';
import { notifyIssue } from './events';
import { recordChanges, snapshotIssue } from './history';
import { detachInheritedLabels } from './labels';
import type { Scope } from './scope';
import { inWorkspace } from './scoped';
import { nestingError, subtreeIds, treeOrder } from './team-tree';

const { issues, teams, workflowStates } = schema;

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

/** The team's identifier ("ENG"): 1-5 letters/digits, starting with a letter; upper-cased. */
function normalizeKey(input: string) {
  const key = input.trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9]{0,4}$/.test(key)) {
    throw new BadRequestError('Team key must be 1-5 letters/digits and start with a letter');
  }
  return key;
}

async function assertKeyFree(ex: Executor, key: string, scope: Scope) {
  const [taken] = await ex
    .select({ id: teams.id })
    .from(teams)
    .where(and(eq(teams.key, key), inWorkspace(teams, scope)));
  if (taken) throw new BadRequestError(`Team key "${key}" is already in use`);
}

/** Serializes hierarchy changes, so two concurrent moves can't together form a cycle. */
const lockHierarchy = (tx: Executor, { workspaceId }: Scope) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`team-hierarchy:${workspaceId}`}))`);

async function checkNesting(ex: Executor, id: string | undefined, parentId: string, scope: Scope) {
  const all = await ex
    .select({ id: teams.id, parentId: teams.parentId, kind: teams.kind })
    .from(teams)
    .where(inWorkspace(teams, scope));
  // The workspace triage's intake team stands outside the hierarchy.
  if (all.some((t) => (t.id === id || t.id === parentId) && t.kind === 'intake')) {
    throw new BadRequestError("The workspace triage can't be nested or hold teams");
  }
  const error = nestingError(all, id, parentId);
  if (error) throw new BadRequestError(error);
}

export async function createTeam(
  input: {
    key: string;
    name: string;
    icon?: string | null;
    parentId?: string | null;
  },
  scope: Scope,
  ex: Executor = db,
) {
  const key = normalizeKey(input.key);
  const name = input.name.trim();
  if (!name) throw new BadRequestError('Team name is required');
  const icon = normalizeIcon(input.icon);
  return ex.transaction(async (tx) => {
    await assertKeyFree(tx, key, scope);
    const parentId = input.parentId ?? null;
    if (parentId) {
      await lockHierarchy(tx, scope);
      await checkNesting(tx, undefined, parentId, scope);
    }
    const [team] = await tx
      .insert(teams)
      .values({ workspaceId: scope.workspaceId, key, name, icon, parentId })
      .returning();
    await tx
      .insert(workflowStates)
      .values(DEFAULT_STATES.map((s, position) => ({ ...s, position, teamId: team!.id })));
    return team!;
  });
}

/**
 * Renames the team, changes its identifier or icon, or moves it. `parentId` nests the team under
 * another (Linear's "Team hierarchy"); null un-nests it. Its own sub-teams move with it. Labels its
 * issues borrowed from teams that are no longer its ancestors become its own copies
 * (`detachInheritedLabels`). A new `key` renumbers nothing but renames every issue (TSK-12 →
 * ENG-12): see `changeKey`.
 */
export async function updateTeam(
  input: {
    id: string;
    name?: string;
    key?: string;
    icon?: string | null;
    parentId?: string | null;
  },
  actor: Actor,
) {
  const patch: Partial<typeof teams.$inferInsert> = {};
  if (input.name !== undefined) {
    patch.name = input.name.trim();
    if (!patch.name) throw new BadRequestError('Team name is required');
  }
  if (input.icon !== undefined) patch.icon = normalizeIcon(input.icon);
  if (input.parentId !== undefined) patch.parentId = input.parentId;
  const key = input.key === undefined ? undefined : normalizeKey(input.key);
  if (Object.keys(patch).length === 0 && key === undefined)
    throw new BadRequestError('Nothing to update');
  return db.transaction(async (tx) => {
    if (input.parentId !== undefined) await lockHierarchy(tx, actor);
    const [current] = await tx
      .select()
      .from(teams)
      .where(and(eq(teams.id, input.id), inWorkspace(teams, actor)));
    if (!current) throw new BadRequestError('Unknown team');
    if (input.parentId) await checkNesting(tx, input.id, input.parentId, actor);
    // Before the rest of the patch, so the history it writes carries the team's old name.
    if (key !== undefined && key !== current.key) await changeKey(tx, input.id, key, actor);
    const [team] =
      Object.keys(patch).length > 0
        ? await tx.update(teams).set(patch).where(eq(teams.id, input.id)).returning()
        : await tx.select().from(teams).where(eq(teams.id, input.id));
    if (input.parentId !== undefined && input.parentId !== current.parentId) {
      const all = await tx
        .select({ id: teams.id, parentId: teams.parentId })
        .from(teams)
        .where(inWorkspace(teams, actor));
      await detachInheritedLabels(tx, subtreeIds(all, input.id), actor);
    }
    return team!;
  });
}

/**
 * Gives the team a new identifier prefix. Each of its issues (trashed ones too) gets a `team`
 * history row from its old identifier to its new one — the same row a team move writes — so old
 * links, MCP refs and notes keep resolving (`resolveIssueId` falls back to those rows), and the
 * timeline says what happened. Live issues are announced so Obsidian renames their notes.
 */
async function changeKey(tx: Executor, teamId: string, key: string, actor: Actor) {
  await assertKeyFree(tx, key, actor);
  const rows = await tx
    .select({ id: issues.id, deletedAt: issues.deletedAt })
    .from(issues)
    .where(eq(issues.teamId, teamId));
  const before = new Map<string, Awaited<ReturnType<typeof snapshotIssue>>>();
  for (const row of rows) before.set(row.id, await snapshotIssue(tx, row.id));
  await tx.update(teams).set({ key }).where(eq(teams.id, teamId));
  for (const row of rows) {
    await recordChanges(tx, row.id, before.get(row.id)!, actor);
    if (!row.deletedAt) await notifyIssue(tx, { type: 'upsert', id: row.id }, actor);
  }
}

/** Every team in hierarchy order — each followed by its sub-teams — with `depth` (0 = top level). */
export async function listTeams(scope: Scope) {
  return treeOrder(
    await db
      .select()
      .from(teams)
      .where(and(inWorkspace(teams, scope), eq(teams.kind, 'team')))
      .orderBy(asc(teams.createdAt)),
  );
}

/**
 * The workspace triage's intake team when workspace triage is on (the team exists and has its
 * Triage status), else null. Off, the team row stays so its issues keep their identifiers.
 */
export async function activeIntakeTeam(ex: Executor, scope: Scope) {
  const [row] = await ex
    .select({ team: teams })
    .from(teams)
    .innerJoin(
      workflowStates,
      and(eq(workflowStates.teamId, teams.id), eq(workflowStates.type, 'triage')),
    )
    .where(and(inWorkspace(teams, scope), eq(teams.kind, 'intake')))
    .limit(1);
  return row?.team ?? null;
}

/** Ids of the team `ref` names and all its sub-teams (a parent team's views include them). */
export async function teamSubtreeIds(
  ex: Executor,
  ref: { teamId?: string; teamKey?: string },
  scope: Scope,
) {
  const all = await ex
    .select({ id: teams.id, key: teams.key, parentId: teams.parentId })
    .from(teams)
    .where(inWorkspace(teams, scope));
  const root = ref.teamId
    ? all.find((t) => t.id === ref.teamId)
    : all.find((t) => t.key === ref.teamKey?.toUpperCase());
  return root ? subtreeIds(all, root.id) : [];
}

/** First-run: a fresh database gets one team so the app is usable immediately. */
export async function ensureDefaultTeam(scope: Scope) {
  const [existing] = await db
    .select({ id: teams.id })
    .from(teams)
    .where(inWorkspace(teams, scope))
    .limit(1);
  if (!existing) await createTeam({ key: 'TSK', name: 'Tasks' }, scope);
}

/**
 * A team by id or key. With neither: the workspace triage (unrouted issues) while it is on, else
 * the oldest regular team — never the intake team otherwise.
 */
export async function resolveTeam(
  ex: Executor,
  ref: { teamId?: string; teamKey?: string },
  scope: Scope,
) {
  if (!ref.teamId && !ref.teamKey) {
    const intake = await activeIntakeTeam(ex, scope);
    if (intake) return intake;
  }
  const where = ref.teamId
    ? eq(teams.id, ref.teamId)
    : ref.teamKey
      ? eq(teams.key, ref.teamKey.toUpperCase())
      : eq(teams.kind, 'team');
  const [team] = await ex
    .select()
    .from(teams)
    .where(and(inWorkspace(teams, scope), where))
    .orderBy(asc(teams.createdAt))
    .limit(1);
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

/**
 * Creates the workspace triage's intake team (services/triage.ts) with its fixed statuses, Triage
 * and Canceled. The caller checks that none exists yet.
 */
export async function createIntakeTeam(tx: Executor, input: { key: string }, scope: Scope) {
  const key = normalizeKey(input.key);
  await assertKeyFree(tx, key, scope);
  const [team] = await tx
    .insert(teams)
    .values({ workspaceId: scope.workspaceId, key, name: 'Triage', icon: 'split', kind: 'intake' })
    .returning();
  await tx.insert(workflowStates).values([
    { teamId: team!.id, name: 'Triage', type: 'triage', color: '#e8833a', position: 0 },
    { teamId: team!.id, name: 'Canceled', type: 'canceled', color: '#8a919e', position: 1 },
  ]);
  return team!;
}
