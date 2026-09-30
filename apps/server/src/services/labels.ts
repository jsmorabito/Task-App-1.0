import { and, asc, eq, inArray, notInArray } from 'drizzle-orm';
import { schema, type Executor } from '../db';
import { ancestry } from './team-tree';

const { labels, teams, issues, issueLabels, recurringIssues, recurringIssueLabels } = schema;

/** The teams whose labels `teamId`'s issues can use: itself, then its ancestors (nearest first). */
export async function labelTeamIds(ex: Executor, teamId: string) {
  const all = await ex.select({ id: teams.id, parentId: teams.parentId }).from(teams);
  return ancestry(all, teamId).map((t) => t.id);
}

/**
 * The labels offered to `teamId`'s issues: its own and its ancestors' (nearest first, as
 * `labelIdsFor` resolves them), then any other team's under a name not already offered, so a label
 * used elsewhere can be picked here too (picking one gives the team its own copy). One label per
 * name, ignoring case; sorted by name.
 */
export async function listLabelsFor(ex: Executor, teamId: string) {
  const chain = await labelTeamIds(ex, teamId);
  const rank = (t: string) => (chain.includes(t) ? chain.indexOf(t) : chain.length);
  // Ordered by id so ties (other teams' labels) resolve the same way `labelIdsFor` copies them.
  const all = await ex.select().from(labels).orderBy(asc(labels.id));
  const byName = new Map<string, (typeof all)[number]>();
  for (const label of all.toSorted((a, b) => rank(a.teamId) - rank(b.teamId))) {
    const key = label.name.toLowerCase();
    if (!byName.has(key)) byName.set(key, label);
  }
  return [...byName.values()].toSorted((a, b) => a.name.localeCompare(b.name));
}

/**
 * Label ids for `names` on an issue (or recurring template) in `teamId`. Like Linear's sub-teams, a
 * name already used by the team or one of its ancestors resolves to that label (the nearest team
 * wins); any other name becomes a new label of the team itself.
 */
export async function labelIdsFor(ex: Executor, teamId: string, names: string[]) {
  const unique = [...new Set(names.map((n) => n.trim()).filter(Boolean))];
  if (!unique.length) return [];
  const chain = await labelTeamIds(ex, teamId);
  const found = await ex
    .select()
    .from(labels)
    .where(and(inArray(labels.teamId, chain), inArray(labels.name, unique)));
  const nearest = new Map<string, (typeof found)[number]>();
  for (const label of found.toSorted((a, b) => chain.indexOf(a.teamId) - chain.indexOf(b.teamId))) {
    if (!nearest.has(label.name)) nearest.set(label.name, label);
  }
  const missing = unique.filter((n) => !nearest.has(n));
  if (missing.length) {
    // A name another team already uses (offered by `listLabelsFor`) keeps that label's color.
    const elsewhere = await ex
      .select({ name: labels.name, color: labels.color })
      .from(labels)
      .where(inArray(labels.name, missing))
      .orderBy(asc(labels.id));
    // First per name, the same label `listLabelsFor` offered (and showed the color of).
    const color = new Map<string, string>();
    for (const l of elsewhere) if (!color.has(l.name)) color.set(l.name, l.color);
    await ex
      .insert(labels)
      .values(missing.map((name) => ({ teamId, name, color: color.get(name) })))
      .onConflictDoNothing();
    const created = await ex
      .select()
      .from(labels)
      .where(and(eq(labels.teamId, teamId), inArray(labels.name, missing)));
    for (const label of created) nearest.set(label.name, label);
  }
  return [...nearest.values()].map((l) => l.id);
}

/**
 * After teams move in the hierarchy (un-nested, or moved under another parent): any label an issue
 * or recurring template of `teamIds` uses that belongs to a team no longer among its ancestors is
 * swapped for a copy owned by the team itself (same name and color), so no issue loses a label.
 * Labels nobody uses simply stop being offered. Names don't change, so there's no history entry.
 */
export async function detachInheritedLabels(ex: Executor, teamIds: string[]) {
  for (const teamId of teamIds) {
    const chain = await labelTeamIds(ex, teamId);
    const onIssues = await ex
      .select({ ownerId: issueLabels.issueId, label: labels })
      .from(issueLabels)
      .innerJoin(labels, eq(labels.id, issueLabels.labelId))
      .innerJoin(issues, eq(issues.id, issueLabels.issueId))
      .where(and(eq(issues.teamId, teamId), notInArray(labels.teamId, chain)));
    const onTemplates = await ex
      .select({ ownerId: recurringIssueLabels.recurringIssueId, label: labels })
      .from(recurringIssueLabels)
      .innerJoin(labels, eq(labels.id, recurringIssueLabels.labelId))
      .innerJoin(recurringIssues, eq(recurringIssues.id, recurringIssueLabels.recurringIssueId))
      .where(and(eq(recurringIssues.teamId, teamId), notInArray(labels.teamId, chain)));
    if (!onIssues.length && !onTemplates.length) continue;

    const copies = new Map<string, string>();
    for (const { label } of [...onIssues, ...onTemplates]) {
      if (copies.has(label.id)) continue;
      await ex
        .insert(labels)
        .values({ teamId, name: label.name, color: label.color })
        .onConflictDoNothing();
      const [own] = await ex
        .select({ id: labels.id })
        .from(labels)
        .where(and(eq(labels.teamId, teamId), eq(labels.name, label.name)));
      copies.set(label.id, own!.id);
    }

    for (const { ownerId, label } of onIssues) {
      await ex
        .insert(issueLabels)
        .values({ issueId: ownerId, labelId: copies.get(label.id)! })
        .onConflictDoNothing();
      await ex
        .delete(issueLabels)
        .where(and(eq(issueLabels.issueId, ownerId), eq(issueLabels.labelId, label.id)));
    }
    for (const { ownerId, label } of onTemplates) {
      await ex
        .insert(recurringIssueLabels)
        .values({ recurringIssueId: ownerId, labelId: copies.get(label.id)! })
        .onConflictDoNothing();
      await ex
        .delete(recurringIssueLabels)
        .where(
          and(
            eq(recurringIssueLabels.recurringIssueId, ownerId),
            eq(recurringIssueLabels.labelId, label.id),
          ),
        );
    }
  }
}
