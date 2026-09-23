import { and, asc, eq, ilike } from 'drizzle-orm';
import { db, schema, type Executor } from '../db';
import { BadRequestError } from './errors';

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

export async function createTeam(input: { key: string; name: string; icon?: string | null }) {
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
    const [team] = await tx.insert(teams).values({ key, name, icon }).returning();
    await tx
      .insert(workflowStates)
      .values(DEFAULT_STATES.map((s, position) => ({ ...s, position, teamId: team!.id })));
    return team!;
  });
}

export async function updateTeam(input: { id: string; icon?: string | null }) {
  const patch: Partial<typeof teams.$inferInsert> = {};
  if (input.icon !== undefined) patch.icon = normalizeIcon(input.icon);
  if (Object.keys(patch).length === 0) throw new BadRequestError('Nothing to update');
  const [team] = await db.update(teams).set(patch).where(eq(teams.id, input.id)).returning();
  if (!team) throw new BadRequestError('Unknown team');
  return team;
}

export function listTeams() {
  return db.select().from(teams).orderBy(asc(teams.createdAt));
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

/** Resolve a state by id or name; with neither, the team's first "unstarted" state (Todo). */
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
    ref.stateId || ref.state
      ? states[0]
      : (states.find((s) => s.type === 'unstarted') ?? states[0]);
  if (!state)
    throw new BadRequestError(`Unknown status "${ref.stateId ?? ref.state}" for this team`);
  return state;
}
