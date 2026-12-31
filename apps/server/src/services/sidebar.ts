import { mergeSidebar, type SidebarEntry } from '@task-app/shared/sidebar';
import { db, schema } from '../db';
import { FIRST_WORKSPACE, type PersonScope } from './scope';
import { ofPerson } from './scoped';
import type { SessionUser } from './users';

const { sidebarPreferences } = schema;

/** Everyone starts with a short sidebar, but for the person whose workspace had every page before. */
const startsWithEverything = (person: SessionUser) =>
  person.isServerOwner && person.workspaceId === FIRST_WORKSPACE.workspaceId;

/** A person's sidebar: every page, in their order, each with whether it shows. */
export async function getSidebar(person: SessionUser) {
  const [saved] = await db
    .select({ items: sidebarPreferences.items })
    .from(sidebarPreferences)
    .where(ofPerson(sidebarPreferences, { workspaceId: person.workspaceId, userId: person.id }));
  return {
    items: mergeSidebar(saved?.items ?? null, startsWithEverything(person)),
    customized: !!saved,
  };
}

export async function saveSidebar(items: SidebarEntry[], { workspaceId, userId }: PersonScope) {
  await db
    .insert(sidebarPreferences)
    .values({ workspaceId, userId, items })
    .onConflictDoUpdate({
      target: [sidebarPreferences.workspaceId, sidebarPreferences.userId],
      set: { items },
    });
}

/** Back to the default, including whatever the default becomes later. */
export async function resetSidebar(who: PersonScope) {
  await db.delete(sidebarPreferences).where(ofPerson(sidebarPreferences, who));
}
