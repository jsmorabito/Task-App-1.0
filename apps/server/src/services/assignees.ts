import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { db, schema, type Executor } from '../db';
import { BadRequestError, NotFoundError } from './errors';
import { notifyIssue } from './events';
import { recordChanges, snapshotIssue } from './history';

const { assignees, issues } = schema;

/** What the owner is called when typing a name (MCP, Obsidian): "me" always means the owner. */
export const OWNER_ALIAS = 'me';

/**
 * Words that mean "no assignee", so a caller (an LLM over MCP, say) that writes
 * `assignee: "none"` unassigns instead of creating an agent called "none". Also not valid agent names.
 */
const UNASSIGNED = new Set(['none', 'null', 'nobody', 'unassigned', 'no assignee']);

/** Owner first, then agents by name — with how many live issues each holds. */
export async function listAssignees() {
  const rows = await db
    .select({
      id: assignees.id,
      kind: assignees.kind,
      name: assignees.name,
      image: assignees.image,
      issueCount: sql<number>`count(${issues.id})::int`,
    })
    .from(assignees)
    .leftJoin(issues, and(eq(issues.assigneeId, assignees.id), isNull(issues.deletedAt)))
    .groupBy(assignees.id)
    .orderBy(sql`${assignees.kind} = 'owner' desc`, asc(sql`lower(${assignees.name})`));
  return rows;
}

const cleanName = (name: string) => {
  const trimmed = name.trim().replace(/\s+/g, ' ');
  if (!trimmed) throw new BadRequestError('An agent needs a name');
  if (trimmed.length > 60) throw new BadRequestError('Agent names are at most 60 characters');
  const lower = trimmed.toLowerCase();
  if (lower === OWNER_ALIAS) throw new BadRequestError('"Me" is you, not an agent');
  if (UNASSIGNED.has(lower)) throw new BadRequestError(`"${trimmed}" can't be an agent's name`);
  return trimmed;
};

const byName = (name: string) => sql`lower(${assignees.name}) = ${name.toLowerCase()}`;

/** Creating twice, or two creates at once, is picking the one that exists. */
export async function createAgent(name: string, ex: Executor = db) {
  const clean = cleanName(name);
  // The unique index on lower(name) decides a race: the loser inserts nothing and reads the winner.
  await ex.insert(assignees).values({ kind: 'agent', name: clean }).onConflictDoNothing();
  const [row] = await ex.select().from(assignees).where(byName(clean));
  return row!;
}

/**
 * The owner's nickname: the name that replaces "Me" in pickers and the timeline. "me" still
 * resolves to the owner in the API whatever it is called. Past timeline rows keep the name they
 * were written with.
 */
export async function setOwnerName(name: string) {
  const clean = name.trim().replace(/\s+/g, ' ');
  if (!clean) throw new BadRequestError('Enter a name');
  if (clean.length > 60) throw new BadRequestError('Names are at most 60 characters');
  const [clash] = await db
    .select({ id: assignees.id })
    .from(assignees)
    .where(sql`${byName(clean)} and ${assignees.kind} <> 'owner'`);
  if (clash) throw new BadRequestError(`An agent is already called ${clean}`);
  const [row] = await db
    .update(assignees)
    .set({ name: clean })
    .where(eq(assignees.kind, 'owner'))
    .returning();
  return row!;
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
    const held = await tx
      .select({ id: issues.id })
      .from(issues)
      .where(eq(issues.assigneeId, id));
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

/**
 * A name to an assignee id: "me" is the owner, anything else an agent by name (case-insensitive).
 * An unknown name creates the agent when `create` (MCP and the picker), else is rejected.
 * `null`, an empty name, or a word like "none" unassigns.
 */
export async function resolveAssignee(
  ex: Executor,
  name: string | null,
  { create = true } = {},
): Promise<string | null> {
  if (name === null) return null;
  const wanted = name.trim();
  if (!wanted || UNASSIGNED.has(wanted.toLowerCase())) return null;
  if (wanted.toLowerCase() === OWNER_ALIAS) {
    const [owner] = await ex.select().from(assignees).where(eq(assignees.kind, 'owner'));
    if (!owner) throw new Error('The owner assignee is missing (migration 0024 seeds it)');
    return owner.id;
  }
  const [row] = await ex.select().from(assignees).where(byName(wanted));
  if (row) return row.id;
  if (!create) throw new NotFoundError(`No assignee called ${wanted}`);
  return (await createAgent(wanted, ex)).id;
}
