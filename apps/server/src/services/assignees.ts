import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { db, schema, type Executor } from '../db';
import type { Actor } from './actor';
import type { PersonScope, Scope, Viewer } from './scope';
import { BadRequestError, NotFoundError } from './errors';
import { notifyIssue } from './events';
import { recordChanges, snapshotIssue } from './history';
import { inWorkspace } from './scoped';

const { assignees, issues, memberships, users } = schema;

/**
 * What someone calls themselves when typing a name (Claude over MCP, the agent chat): the person the
 * change is made for. Clients that know who is meant, like the web and triage rules, send the
 * assignee's id instead.
 */
export const SELF_ALIAS = 'me';

/**
 * Words that mean "no assignee", so a caller (an LLM over MCP, say) that writes
 * `assignee: "none"` unassigns instead of creating an agent called "none". Also not valid names.
 */
const UNASSIGNED = new Set(['none', 'null', 'nobody', 'unassigned', 'no assignee']);

const isOwner = sql<boolean>`${memberships.role} is not distinct from 'owner'`;

/** When a person lost access to their workspace, or was suspended everywhere; null for agents. */
const accessEndedAt = sql<Date | null>`coalesce(${memberships.deactivatedAt}, ${users.suspendedAt})`;
/** A person's row in `memberships`, for the workspace their `assignees` row is in. */
const ofMembership = and(
  eq(memberships.workspaceId, assignees.workspaceId),
  eq(memberships.userId, assignees.userId),
);

/**
 * The person asking, then other people, then agents by name — with how many live issues
 * each holds.
 * Deactivated people aren't offered; issues they hold keep them.
 */
export async function listAssignees({ workspaceId, userId }: Viewer) {
  const isMe = sql<boolean>`${assignees.userId} is not distinct from ${userId}::uuid and ${assignees.userId} is not null`;
  const rows = await db
    .select({
      id: assignees.id,
      kind: assignees.kind,
      name: assignees.name,
      isOwner,
      isMe,
      image: assignees.image,
      issueCount: sql<number>`count(${issues.id})::int`,
    })
    .from(assignees)
    .leftJoin(users, eq(users.id, assignees.userId))
    .leftJoin(memberships, ofMembership)
    .leftJoin(issues, and(eq(issues.assigneeId, assignees.id), isNull(issues.deletedAt)))
    .where(and(inWorkspace(assignees, { workspaceId }), isNull(accessEndedAt)))
    .groupBy(assignees.id, memberships.role)
    .orderBy(
      sql`(${isMe}) desc`,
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
  if (lower === SELF_ALIAS) {
    throw new BadRequestError(
      who === 'agent' ? '"Me" is you, not an agent' : '"Me" would be confusing with several people',
    );
  }
  if (UNASSIGNED.has(lower)) throw new BadRequestError(`"${trimmed}" can't be a name`);
  return trimmed;
};

export const cleanPersonName = (name: string) => cleanName(name, 'person');

/** A name to start with, from an email: `sam.lee+work@…` is Sam Lee, `sam10@…` is Sam. */
export function nameFromEmail(email: string) {
  const words =
    email
      .split('@')[0]!
      .split('+')[0]!
      .match(/\p{L}+/gu) ?? [];
  const name = words
    .map((word) => word[0]!.toUpperCase() + word.slice(1))
    .join(' ')
    .slice(0, 50)
    .trim();
  const lower = name.toLowerCase();
  return !name || lower === SELF_ALIAS || UNASSIGNED.has(lower) ? 'Owner' : name;
}

/** Names the owner after their email if they are still "Me", which says nothing once others join. */
export async function nameOwner(
  ex: Executor,
  owner: PersonScope & { name: string; email: string },
) {
  if (owner.name.toLowerCase() !== SELF_ALIAS) return owner.name;
  const name = nameFromEmail(owner.email);
  for (let n = 1; ; n++) {
    const free = n === 1 ? name : `${name} ${n}`;
    const [taken] = await ex
      .select({ id: assignees.id })
      .from(assignees)
      .where(byName(free, owner));
    if (taken) continue;
    await ex.update(assignees).set({ name: free }).where(personIn(owner.userId, owner));
    return free;
  }
}

const byName = (name: string, scope: Scope) =>
  and(inWorkspace(assignees, scope), sql`lower(${assignees.name}) = ${name.toLowerCase()}`);
const personIn = (userId: string, scope: Scope) =>
  and(inWorkspace(assignees, scope), eq(assignees.userId, userId));

/** Creating twice, or two creates at once, is picking the one that exists. */
export async function createAgent(name: string, scope: Scope, ex: Executor = db) {
  const clean = cleanName(name, 'agent');
  // The unique index on lower(name) decides a race: the loser inserts nothing and reads the winner.
  await ex
    .insert(assignees)
    .values({ workspaceId: scope.workspaceId, kind: 'agent', name: clean })
    .onConflictDoNothing();
  const [row] = await ex.select().from(assignees).where(byName(clean, scope));
  return row!;
}

/**
 * A person's name in pickers and the timeline. Past timeline rows keep the name they were written
 * with. Until someone else joins, the owner may go by "Me".
 */
export async function setPersonName(userId: string, name: string, scope: Scope) {
  const alone = (await db.$count(memberships, inWorkspace(memberships, scope))) === 1;
  const clean = alone && name.trim().toLowerCase() === SELF_ALIAS ? 'Me' : cleanPersonName(name);
  const [clash] = await db
    .select({ id: assignees.id })
    .from(assignees)
    .where(sql`${byName(clean, scope)} and ${assignees.userId} is distinct from ${userId}`);
  if (clash) throw new BadRequestError(`Someone is already called ${clean}`);
  const [row] = await db
    .update(assignees)
    .set({ name: clean })
    .where(personIn(userId, scope))
    .returning();
  if (!row) throw new NotFoundError('Account not found');
  return row;
}

const IMAGE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_IMAGE_CHARS = 60_000;

/** A picture is a small `data:image/png|jpeg|webp` URL (the web resizes it), or null to clear. */
export function checkImage(image: string | null) {
  if (image !== null && (image.length > MAX_IMAGE_CHARS || !IMAGE.test(image))) {
    throw new BadRequestError('The image must be a small PNG, JPEG or WebP');
  }
}

/** A person's own picture. */
export async function setPersonImage(userId: string, image: string | null, scope: Scope) {
  checkImage(image);
  const [row] = await db
    .update(assignees)
    .set({ image })
    .where(personIn(userId, scope))
    .returning({ id: assignees.id });
  if (!row) throw new NotFoundError('Account not found');
}

export async function setAgentImage(id: string, image: string | null, scope: Scope) {
  checkImage(image);
  const [row] = await db
    .update(assignees)
    .set({ image })
    .where(and(eq(assignees.id, id), eq(assignees.kind, 'agent'), inWorkspace(assignees, scope)))
    .returning({ id: assignees.id });
  if (!row) throw new NotFoundError('Agent not found');
}

/**
 * Deletes an agent. Each issue it held (trashed ones too) is unassigned through the history, so
 * its timeline says so and connectors hear it; recurring templates fall back to unassigned via
 * the foreign key.
 */
export async function deleteAgent(id: string, actor: Actor) {
  await db.transaction(async (tx) => {
    const [agent] = await tx
      .select()
      .from(assignees)
      .where(and(eq(assignees.id, id), eq(assignees.kind, 'agent'), inWorkspace(assignees, actor)));
    if (!agent) throw new NotFoundError('Agent not found');
    const held = await tx.select({ id: issues.id }).from(issues).where(eq(issues.assigneeId, id));
    for (const { id: issueId } of held) {
      const before = await snapshotIssue(tx, issueId);
      await tx
        .update(issues)
        .set({ assigneeId: null, updatedAt: new Date() })
        .where(eq(issues.id, issueId));
      await recordChanges(tx, issueId, before, actor);
      await notifyIssue(tx, { type: 'upsert', id: issueId }, actor);
    }
    await tx.delete(assignees).where(eq(assignees.id, id));
  });
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * A name to an assignee id: "me" is the viewer (who the change is made for; refused when
 * there is nobody), anything else a person or an agent by name
 * (case-insensitive). An unknown name creates the agent when `create` (MCP), else is rejected.
 * An assignee's id works too and never creates anything: the web sends it, since a name it has cached
 * may have changed. Someone whose access was removed is refused unless `inactive` (to look up what they
 * hold, never to assign). `null`, an empty name, or a word like "none" unassigns.
 */
export async function resolveAssignee(
  ex: Executor,
  name: string | null,
  who: Viewer,
  { create = true, inactive = false } = {},
): Promise<string | null> {
  if (name === null) return null;
  const wanted = name.trim();
  if (!wanted || UNASSIGNED.has(wanted.toLowerCase())) return null;
  if (wanted.toLowerCase() === SELF_ALIAS) {
    if (!who.userId) throw new BadRequestError('"me" needs a person: use a name');
    const [self] = await ex
      .select({ id: assignees.id })
      .from(assignees)
      .where(personIn(who.userId, who));
    if (!self) throw new NotFoundError('Account not found');
    return self.id;
  }
  const [row] = await ex
    .select({ id: assignees.id, name: assignees.name, accessEndedAt })
    .from(assignees)
    .leftJoin(users, eq(users.id, assignees.userId))
    .leftJoin(memberships, ofMembership)
    .where(
      UUID.test(wanted)
        ? and(eq(assignees.id, wanted), inWorkspace(assignees, who))
        : byName(wanted, who),
    );
  if (row?.accessEndedAt && !inactive)
    throw new BadRequestError(`${row.name} no longer has access`);
  if (row) return row.id;
  if (UUID.test(wanted)) throw new NotFoundError('That assignee no longer exists');
  if (!create) throw new NotFoundError(`No assignee called ${wanted}`);
  return (await createAgent(wanted, who, ex)).id;
}

/**
 * The assignee an automation may give work to: null when it is gone or lost access. By id, not by
 * name: an owner on their own is called "Me", which means nobody to an automation.
 */
export async function assignableId(ex: Executor, id: string, scope: Scope): Promise<string | null> {
  const [row] = await ex
    .select({ id: assignees.id })
    .from(assignees)
    .leftJoin(users, eq(users.id, assignees.userId))
    .leftJoin(memberships, ofMembership)
    .where(and(eq(assignees.id, id), inWorkspace(assignees, scope), isNull(accessEndedAt)));
  return row?.id ?? null;
}
