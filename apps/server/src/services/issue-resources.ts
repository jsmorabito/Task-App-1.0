import { and, eq } from 'drizzle-orm';
import { db, schema, type Executor } from '../db';
import type { Actor } from './actor';
import { BadRequestError, NotFoundError } from './errors';
import { recordLink } from './history';
import { resolveIssueRef } from './issues';
import { fetchPreview, normalizeUrl } from './link-preview';
import type { Scope } from './scope';
import { inWorkspace } from './scoped';
import type { AddIssueResourceInput, UpdateIssueResourceInput } from './schemas';

const { issueResources, issues } = schema;

/**
 * Linear's "Add link…": URLs attached to an issue, shown under Resources with the page's title,
 * description and icon. Adding and removing one are issue history ("linked …"). Adding a URL the
 * issue already has returns the existing link (with a newly typed title applied).
 */
export async function addIssueResource(input: AddIssueResourceInput, actor: Actor) {
  const url = normalizeUrl(input.url);
  if (!url) throw new BadRequestError(`Not a link: ${input.url}`);
  const issueId = await resolveIssueRef(input.ref, actor);
  const typed = input.title?.trim() || null;

  const [existing] = await db
    .select()
    .from(issueResources)
    .where(and(eq(issueResources.issueId, issueId), eq(issueResources.url, url)));
  if (existing) {
    if (!typed || typed === existing.title) return existing;
    return updateIssueResource({ id: existing.id, title: typed }, actor);
  }

  // Read before the transaction: the page can take seconds, and holds no lock meanwhile.
  const preview = await fetchPreview(url);
  const title = typed ?? preview.title;
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(issueResources)
      .values({
        issueId,
        url,
        title,
        description: preview.description,
        iconUrl: preview.iconUrl,
        source: actor.source,
      })
      // Added twice at once: the second is a no-op.
      .onConflictDoNothing()
      .returning();
    if (!row) {
      const [again] = await tx
        .select()
        .from(issueResources)
        .where(and(eq(issueResources.issueId, issueId), eq(issueResources.url, url)));
      return again!;
    }
    await recordLink(
      tx,
      issueId,
      { from: null, to: { url, title, iconUrl: preview.iconUrl } },
      actor,
    );
    return row;
  });
}

/** Renames a link; an empty title goes back to showing the URL. */
export async function updateIssueResource(input: UpdateIssueResourceInput, scope: Scope) {
  await findResource(db, input.id, scope);
  const [row] = await db
    .update(issueResources)
    .set({ title: input.title?.trim() || null })
    .where(eq(issueResources.id, input.id))
    .returning();
  return row!;
}

export async function removeIssueResource(id: string, actor: Actor) {
  return db.transaction(async (tx) => {
    const resource = await findResource(tx, id, actor);
    await tx.delete(issueResources).where(eq(issueResources.id, id));
    await recordLink(
      tx,
      resource.issueId,
      {
        from: { url: resource.url, title: resource.title, iconUrl: resource.iconUrl },
        to: null,
      },
      actor,
    );
  });
}

/** A link, refusing one whose issue is in the trash (it can't be edited there). */
async function findResource(ex: Executor, id: string, scope: Scope) {
  const [row] = await ex
    .select({ resource: issueResources, deletedAt: issues.deletedAt })
    .from(issueResources)
    .innerJoin(issues, eq(issues.id, issueResources.issueId))
    .where(and(eq(issueResources.id, id), inWorkspace(issues, scope)));
  if (!row) throw new NotFoundError(`Link ${id} not found`);
  if (row.deletedAt) throw new NotFoundError('The issue is in the trash');
  return row.resource;
}
