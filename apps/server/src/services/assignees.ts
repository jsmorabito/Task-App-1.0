import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { db, schema, type Executor } from '../db';
import { BadRequestError, NotFoundError } from './errors';
import { notifyIssue } from './events';
import { recordChanges, snapshotIssue } from './history';

const { assignees, issues, users } = schema;

/**
 * What the owner is called when typing a name (MCP, Obsidian): "me" always means the owner. Clients
 * that know who is meant send something else: the web and triage rules the assignee's id.
 */
export const OWNER_ALIAS = 'me';

/**
 * Words that mean "no assignee", so a caller (an LLM over MCP, say) that writes
 * `assignee: "none"` unassigns instead of creating an agent called "none". Also not valid names.
 */
const UNASSIGNED = new Set(['none', 'null', 'nobody', 'unassigned', 'no assignee']);

const isOwner = sql<boolean>`${users.role} is not distinct from 'owner'`;

/**
 * The owner, then other people, then agents by name — with how many live issues each holds.
 * Deactivated people aren't offered; issues they hold keep them.
 */
export async function listAssignees() {
  const rows = await db
    .select({
      id: assignees.id,
      kind: assignees.kind,
      name: assignees.name,
      isOwner,
      image: assignees.image,
      issueCount: sql<number>`count(${issues.id})::int`,
    })
    .from(assignees)
    .leftJoin(users, eq(users.id, assignees.userId))
    .leftJoin(issues, and(eq(issues.assigneeId, assignees.id), isNull(issues.deletedAt)))
    .where(isNull(users.deactivatedAt))
    .groupBy(assignees.id, users.role)
    .orderBy(
      sql`${isOwner} desc`,
      sql`${assignees.kind} = 'person' desc`,
      asc(sql`lower(${assignees.name})`),
    );
  return rows;
}

const cleanName = (name: string, who: 'agent' | 'person') => {
  const trimmed = name.trim().replace(/\s+/g, ' ');
  if (!trimmed)
    throw new BadRequestError(who === 'agent' ? 'An agent needs a name' : 'Enter a name');
  if (trimmed.length > 60) throw new BadRequestError('Names are at most 60 characters');
  const lower = trimmed.toLowerCase();
  if (lower === OWNER_ALIAS) {
    throw new BadRequestError(
      who === 'agent' ? '"Me" is you, not an agent' : '"Me" would be confusing with several people',
    );
  }
  if (UNASSIGNED.has(lower)) throw new BadRequestError(`"${trimmed}" can't be a name`);
  return trimmed;
};

export const cleanPersonName = (name: string) => cleanName(name, 'person');

const byName = (name: string) => sql`lower(${assignees.name}) = ${name.toLowerCase()}`;

/** Creating twice, or two creates at once, is picking the one that exists. */
export async function createAgent(name: string, ex: Executor = db) {
  const clean = cleanName(name, 'agent');
  // The unique index on lower(name) decides a race: the loser inserts nothing and reads the winner.
  await ex.insert(assignees).values({ kind: 'agent', name: clean }).onConflictDoNothing();
  const [row] = await ex.select().from(assignees).where(byName(clean));
  return row!;
}

/**
 * A person's name in pickers and the timeline. Past timeline rows keep the name they were written
 * with. Until someone else joins, the owner may go by "Me".
 */
export async function setPersonName(userId: string, name: string) {
  const alone = (await db.$count(users)) === 1;
  const clean = alone && name.trim().toLowerCase() === OWNER_ALIAS ? 'Me' : cleanPersonName(name);
  const [clash] = await db
    .select({ id: assignees.id })
    .from(assignees)
    .where(sql`${byName(clean)} and ${assignees.userId} is distinct from ${userId}`);
  if (clash) throw new BadRequestError(`Someone is already called ${clean}`);
  const [row] = await db
    .update(assignees)
    .set({ name: clean })
    .where(eq(assignees.userId, userId))
    .returning();
  if (!row) throw new NotFoundError('Account not found');
  return row;
}

const IMAGE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_IMAGE_CHARS = 60_000;

/** An agent's picture: a small `data:image/png|jpeg|webp` URL (the web resizes it), or null to clear. */
export async function setAgentImage(id: string, image: string | null) {
  if (image !== null && (image.length > MAX_IMAGE_CHARS || !IMAGE.test(image))) {
    throw new BadRequestError('The image must be a small PNG, JPEG or WebP');
  }
  const [row] = await db
    .update(assignees)
    .set({ image })
    .where(and(eq(assignees.id, id), eq(assignees.kind, 'agent')))
    .returning({ id: assignees.id });
  if (!row) throw new NotFoundError('Agent not found');
}

/**
 * Deletes an agent. Each issue it held (trashed ones too) is unassigned through the history, so
 * its timeline says so and connectors hear it; recurring templates fall back to unassigned via
 * the foreign key.
 */
export async function deleteAgent(id: string, source = 'user') {
  await db.transaction(async (tx) => {
    const [agent] = await tx
      .select()
      .from(assignees)
      .where(and(eq(assignees.id, id), eq(assignees.kind, 'agent')));
    if (!agent) throw new NotFoundError('Agent not found');
    const held = await tx.select({ id: issues.id }).from(issues).where(eq(issues.assigneeId, id));
    for (const { id: issueId } of held) {
      const before = await snapshotIssue(tx, issueId);
      await tx
        .update(issues)
        .set({ assigneeId: null, updatedAt: new Date() })
        .where(eq(issues.id, issueId));
      await recordChanges(tx, issueId, before, source);
      await notifyIssue(tx, { type: 'upsert', id: issueId });
    }
    await tx.delete(assignees).where(eq(assignees.id, id));
  });
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * A name to an assignee id: "me" is the owner, anything else a person or an agent by name
 * (case-insensitive). An unknown name creates the agent when `create` (MCP), else is rejected.
 * An assignee's id works too and never creates anything: the web sends it, since a name it has cached
 * may have changed. Someone whose access was removed is refused unless `inactive` (to look up what they
 * hold, never to assign). `null`, an empty name, or a word like "none" unassigns.
 */
export async function resolveAssignee(
  ex: Executor,
  name: string | null,
  { create = true, inactive = false } = {},
): Promise<string | null> {
  if (name === null) return null;
  const wanted = name.trim();
  if (!wanted || UNASSIGNED.has(wanted.toLowerCase())) return null;
  if (wanted.toLowerCase() === OWNER_ALIAS) {
    const [owner] = await ex
      .select({ id: assignees.id })
      .from(assignees)
      .innerJoin(users, eq(users.id, assignees.userId))
      .where(eq(users.role, 'owner'));
    if (!owner) throw new Error('The owner account is missing (migration 0032 creates it)');
    return owner.id;
  }
  const [row] = await ex
    .select({ id: assignees.id, name: assignees.name, deactivatedAt: users.deactivatedAt })
    .from(assignees)
    .leftJoin(users, eq(users.id, assignees.userId))
    .where(UUID.test(wanted) ? eq(assignees.id, wanted) : byName(wanted));
  if (row?.deactivatedAt && !inactive)
    throw new BadRequestError(`${row.name} no longer has access`);
  if (row) return row.id;
  if (UUID.test(wanted)) throw new NotFoundError('That assignee no longer exists');
  if (!create) throw new NotFoundError(`No assignee called ${wanted}`);
  return (await createAgent(wanted, ex)).id;
}

/** The name an automation assigns by, or null when that assignee is gone or lost access. */
export async function assignableName(ex: Executor, id: string): Promise<string | null> {
  const [row] = await ex
    .select({ name: assignees.name })
    .from(assignees)
    .leftJoin(users, eq(users.id, assignees.userId))
    .where(and(eq(assignees.id, id), isNull(users.deactivatedAt)));
  return row?.name ?? null;
}
