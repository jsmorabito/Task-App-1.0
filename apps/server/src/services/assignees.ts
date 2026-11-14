import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { db, schema, type Executor } from '../db';
import { BadRequestError, NotFoundError } from './errors';

const { assignees, issues } = schema;

/** What the owner is called when typing a name (MCP, Obsidian): "me" always means the owner. */
export const OWNER_ALIAS = 'me';

/** Owner first, then agents by name — with how many open-or-not live issues each holds. */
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
  if (trimmed.toLowerCase() === OWNER_ALIAS) throw new BadRequestError('"Me" is you, not an agent');
  return trimmed;
};

export async function createAgent(name: string, ex: Executor = db) {
  const clean = cleanName(name);
  const [existing] = await ex
    .select()
    .from(assignees)
    .where(sql`lower(${assignees.name}) = ${clean.toLowerCase()}`);
  if (existing) return existing; // Creating twice is picking the one that exists.
  const [row] = await ex.insert(assignees).values({ kind: 'agent', name: clean }).returning();
  return row!;
}

export async function renameAgent(id: string, name: string) {
  const clean = cleanName(name);
  const [clash] = await db
    .select({ id: assignees.id })
    .from(assignees)
    .where(sql`lower(${assignees.name}) = ${clean.toLowerCase()} and ${assignees.id} <> ${id}`);
  if (clash) throw new BadRequestError(`There is already an assignee called ${clean}`);
  const [row] = await db
    .update(assignees)
    .set({ name: clean })
    .where(and(eq(assignees.id, id), eq(assignees.kind, 'agent')))
    .returning();
  if (!row) throw new NotFoundError('Agent not found');
  return row;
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
    .where(sql`lower(${assignees.name}) = ${clean.toLowerCase()} and ${assignees.kind} <> 'owner'`);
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

/** Its issues become unassigned (the FK sets null); the owner can't be deleted. */
export async function deleteAgent(id: string) {
  const [row] = await db
    .delete(assignees)
    .where(and(eq(assignees.id, id), eq(assignees.kind, 'agent')))
    .returning({ id: assignees.id });
  if (!row) throw new NotFoundError('Agent not found');
}

/**
 * A name to an assignee id: "me" is the owner, anything else an agent by name (case-insensitive).
 * An unknown name creates the agent when `create` (MCP and the picker), else is rejected.
 * `null` unassigns.
 */
export async function resolveAssignee(
  ex: Executor,
  name: string | null,
  { create = true } = {},
): Promise<string | null> {
  if (name === null) return null;
  const wanted = name.trim();
  if (!wanted) return null;
  if (wanted.toLowerCase() === OWNER_ALIAS) {
    const [owner] = await ex.select().from(assignees).where(eq(assignees.kind, 'owner'));
    return owner!.id;
  }
  const [row] = await ex
    .select()
    .from(assignees)
    .where(sql`lower(${assignees.name}) = ${wanted.toLowerCase()}`);
  if (row) return row.id;
  if (!create) throw new NotFoundError(`No assignee called ${wanted}`);
  return (await createAgent(wanted, ex)).id;
}
