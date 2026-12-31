import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { db, schema, type Executor } from '../db';
import { checkImage, cleanPersonName } from './assignees';
import { BadRequestError, ForbiddenError, NameError } from './errors';
import type { Scope } from './scope';
import { createTeam } from './teams';
import { activeMemberships, lockAccount, type Role } from './users';

const { assignees, memberships, workspaces } = schema;

/**
 * Creating workspaces and getting into them. Anyone with an account can create one: they own it, and
 * nobody else, the server owner included, is in it until invited.
 */

const MAX_NAME = 60;
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function cleanName(input: string) {
  const name = input.trim().replace(/\s+/g, ' ');
  if (!name) throw new BadRequestError('Enter a name');
  if (name.length > MAX_NAME) throw new BadRequestError(`Names are at most ${MAX_NAME} characters`);
  return name;
}

/** Whether an address could be a workspace's at all. */
export const isSlug = (slug: string) => slug.length >= 2 && slug.length <= 40 && SLUG.test(slug);

function cleanSlug(input: string) {
  const slug = input.trim();
  if (!isSlug(slug)) {
    throw new BadRequestError(
      'Use 2 to 40 lowercase letters, digits and single hyphens for the address',
    );
  }
  return slug;
}

/** The workspaces someone has access to, in the order they joined them. */
export async function listWorkspacesOf(userId: string) {
  return db
    .select({
      slug: workspaces.slug,
      name: workspaces.name,
      image: workspaces.image,
      role: memberships.role,
    })
    .from(memberships)
    .innerJoin(workspaces, eq(workspaces.id, memberships.workspaceId))
    .where(and(eq(memberships.userId, userId), isNull(memberships.deactivatedAt)))
    .orderBy(asc(memberships.createdAt), asc(workspaces.slug));
}

/** What someone goes by: in `prefer` if they are there, else where they have been longest. */
async function profileOf(ex: Executor, userId: string, prefer?: Scope) {
  const [row] = await ex
    .select({ name: assignees.name, image: assignees.image })
    .from(assignees)
    .innerJoin(
      memberships,
      and(
        eq(memberships.workspaceId, assignees.workspaceId),
        eq(memberships.userId, assignees.userId),
      ),
    )
    .where(eq(assignees.userId, userId))
    .orderBy(
      sql`${memberships.workspaceId} is distinct from ${prefer?.workspaceId ?? null}::uuid`,
      asc(memberships.createdAt),
    )
    .limit(1);
  return row;
}

/**
 * Puts an account in a workspace, with a name there: the one given, else the one they go by elsewhere.
 * Call it with the account locked (or just created).
 */
export async function addMember(
  tx: Executor,
  { workspaceId }: Scope,
  userId: string,
  { role, name, from }: { role: Role; name?: string; from?: Scope },
) {
  const profile = await profileOf(tx, userId, from);
  const wanted = name?.trim() || profile?.name;
  if (!wanted) throw new NameError('Enter a name');
  let clean: string;
  if (role === 'owner' && wanted === profile?.name) {
    clean = wanted; // on their own there, so even "Me" is clear
  } else {
    try {
      clean = cleanPersonName(wanted);
    } catch (error) {
      throw error instanceof BadRequestError ? new NameError(error.message) : error;
    }
  }
  const [member] = await tx
    .insert(memberships)
    .values({ workspaceId, userId, role })
    .onConflictDoNothing()
    .returning({ id: memberships.userId });
  if (!member) {
    throw new BadRequestError('This account is already in the workspace, or was removed from it');
  }
  const [person] = await tx
    .insert(assignees)
    .values({ workspaceId, kind: 'person', name: clean, userId, image: profile?.image })
    .onConflictDoNothing()
    .returning({ id: assignees.id });
  if (!person) throw new NameError(`The name ${clean} is taken. Choose another one.`);
}

/**
 * A new workspace with one team, called like it, so issues can be created at once. `from`: the
 * workspace its creator is using, whose name and picture they keep.
 */
export async function createWorkspace(
  userId: string,
  input: { name: string; slug: string; teamKey: string },
  from?: Scope,
) {
  const name = cleanName(input.name);
  const slug = cleanSlug(input.slug);
  return db.transaction(async (tx) => {
    const account = await lockAccount(tx, userId);
    if (account.suspendedAt || (await activeMemberships(tx, userId)) === 0) {
      throw new ForbiddenError('Your account no longer has access');
    }
    // The unique address decides between two created at once.
    const [workspace] = await tx
      .insert(workspaces)
      .values({ slug, name })
      .onConflictDoNothing()
      .returning();
    if (!workspace) throw new BadRequestError(`The address "${slug}" is taken`);
    const scope = { workspaceId: workspace.id };
    await addMember(tx, scope, userId, { role: 'owner', from });
    await createTeam({ key: input.teamKey, name }, scope, tx);
    return { slug, name };
  });
}

/** The address stays: links, connectors and calendars contain it. */
export async function renameWorkspace(input: string, { workspaceId }: Scope) {
  const name = cleanName(input);
  await db.update(workspaces).set({ name }).where(eq(workspaces.id, workspaceId));
  return { name };
}

/** Its picture in the switcher; null goes back to the letter. */
export async function setWorkspaceImage(image: string | null, { workspaceId }: Scope) {
  checkImage(image);
  await db.update(workspaces).set({ image }).where(eq(workspaces.id, workspaceId));
}
