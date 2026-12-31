import { and, asc, eq, inArray, isNull, notInArray, sql } from 'drizzle-orm';
import { db, schema, type Executor } from '../db';
import type { Actor } from './actor';
import { BadRequestError, NotFoundError } from './errors';
import { notifyIssue } from './events';
import { recordChanges, snapshotIssue } from './history';
import type { Scope } from './scope';
import { inWorkspace, ofWorkspaceTeam } from './scoped';
import { ancestry } from './team-tree';

const { labels, teams, issues, issueLabels, recurringIssues, recurringIssueLabels } = schema;

/** The teams whose labels `teamId`'s issues can use: itself, then its ancestors (nearest first). */
export async function labelTeamIds(ex: Executor, teamId: string, scope: Scope) {
  const all = await ex
    .select({ id: teams.id, parentId: teams.parentId })
    .from(teams)
    .where(inWorkspace(teams, scope));
  return ancestry(all, teamId).map((t) => t.id);
}

/**
 * The labels offered to `teamId`'s issues: its own and its ancestors' (nearest first, as
 * `labelIdsFor` resolves them), then any other team's under a name not already offered, so a label
 * used elsewhere can be picked here too (picking one gives the team its own copy). One label per
 * name, ignoring case; sorted by name.
 */
export async function listLabelsFor(ex: Executor, teamId: string, scope: Scope) {
  const chain = await labelTeamIds(ex, teamId, scope);
  const rank = (t: string) => (chain.includes(t) ? chain.indexOf(t) : chain.length);
  // Ordered by id so ties (other teams' labels) resolve the same way `labelIdsFor` copies them.
  const all = await ex
    .select()
    .from(labels)
    .where(ofWorkspaceTeam(labels.teamId, scope))
    .orderBy(asc(labels.id));
  const byName = new Map<string, (typeof all)[number]>();
  for (const label of all.toSorted((a, b) => rank(a.teamId) - rank(b.teamId))) {
    const key = label.name.toLowerCase();
    if (!byName.has(key)) byName.set(key, label);
  }
  return [...byName.values()].toSorted((a, b) => a.name.localeCompare(b.name));
}

type Label = typeof labels.$inferSelect;

/**
 * A copy of `source` (another team's label) owned by `teamId`, or the team's own label of that name
 * if it has one. A label in a group is copied into the team's group of the same name (created if
 * missing), so the copy stays exclusive with its siblings; if that name is taken by a plain label,
 * the copy is left ungrouped.
 */
async function ownCopy(ex: Executor, teamId: string, source: Label): Promise<Label> {
  let parentId: string | null = null;
  if (source.parentId) {
    const [group] = await ex.select().from(labels).where(eq(labels.id, source.parentId));
    if (group) {
      await ex
        .insert(labels)
        .values({ teamId, name: group.name, color: group.color, isGroup: true })
        .onConflictDoNothing();
      const [own] = await ex
        .select()
        .from(labels)
        .where(and(eq(labels.teamId, teamId), eq(labels.name, group.name)));
      if (own?.isGroup) parentId = own.id;
    }
  }
  await ex
    .insert(labels)
    .values({ teamId, name: source.name, color: source.color, parentId })
    .onConflictDoNothing();
  const [own] = await ex
    .select()
    .from(labels)
    .where(and(eq(labels.teamId, teamId), eq(labels.name, source.name)));
  return own!;
}

/**
 * Label ids for `names` on an issue (or recurring template) in `teamId`. Like Linear's sub-teams, a
 * name already used by the team or one of its ancestors resolves to that label (the nearest team
 * wins); a name another team uses becomes a copy of that label (`ownCopy`); any other name becomes a
 * new label of the team itself. Groups are never applied: a group's name is refused, or with
 * `groups: 'skip'` left out (for input the owner can't be asked to fix: Obsidian notes and other
 * connectors, a team move re-resolving names). Of several labels from one group only the last one
 * listed is kept: a group's labels are exclusive.
 */
export async function labelIdsFor(
  ex: Executor,
  teamId: string,
  names: string[],
  scope: Scope,
  { groups = 'refuse' }: { groups?: 'refuse' | 'skip' } = {},
) {
  const unique = [...new Set(names.map((n) => n.trim()).filter(Boolean))];
  if (!unique.length) return [];
  const chain = await labelTeamIds(ex, teamId, scope);
  const found = await ex
    .select()
    .from(labels)
    .where(and(inArray(labels.teamId, chain), inArray(labels.name, unique)));
  const nearest = new Map<string, Label>();
  for (const label of found.toSorted((a, b) => chain.indexOf(a.teamId) - chain.indexOf(b.teamId))) {
    if (!nearest.has(label.name)) nearest.set(label.name, label);
  }
  const missing = unique.filter((n) => !nearest.has(n));
  if (missing.length) {
    // A name another team already uses: the first per name, the same label `listLabelsFor`
    // offered (and showed the color and group of).
    const elsewhere = await ex
      .select()
      .from(labels)
      .where(
        and(
          inArray(labels.name, missing),
          eq(labels.isGroup, false),
          ofWorkspaceTeam(labels.teamId, scope),
        ),
      )
      .orderBy(asc(labels.id));
    const source = new Map<string, Label>();
    for (const l of elsewhere) if (!source.has(l.name)) source.set(l.name, l);
    for (const name of missing) {
      const from = source.get(name);
      if (from) {
        nearest.set(name, await ownCopy(ex, teamId, from));
        continue;
      }
      await ex.insert(labels).values({ teamId, name }).onConflictDoNothing();
      const [created] = await ex
        .select()
        .from(labels)
        .where(and(eq(labels.teamId, teamId), eq(labels.name, name)));
      nearest.set(name, created!);
    }
  }
  const resolved = unique.map((n) => nearest.get(n)!);
  const group = resolved.find((l) => l.isGroup);
  if (group && groups === 'refuse') {
    throw new BadRequestError(`"${group.name}" is a label group: pick one of its labels`);
  }
  return keepOnePerGroup(resolved.filter((l) => !l.isGroup)).map((l) => l.id);
}

/** `resolved` (in the order given) with only the last label of each group. */
export function keepOnePerGroup<T extends { parentId: string | null }>(resolved: T[]) {
  const lastOfGroup = new Map<string, T>();
  for (const l of resolved) if (l.parentId) lastOfGroup.set(l.parentId, l);
  return resolved.filter((l) => !l.parentId || lastOfGroup.get(l.parentId) === l);
}

/**
 * After teams move in the hierarchy (un-nested, or moved under another parent): any label an issue
 * or recurring template of `teamIds` uses that belongs to a team no longer among its ancestors is
 * swapped for a copy owned by the team itself (same name and color), so no issue loses a label.
 * Labels nobody uses simply stop being offered. Names don't change, so there's no history entry.
 */
export async function detachInheritedLabels(ex: Executor, teamIds: string[], scope: Scope) {
  for (const teamId of teamIds) {
    const chain = await labelTeamIds(ex, teamId, scope);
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
      if (!copies.has(label.id)) copies.set(label.id, (await ownCopy(ex, teamId, label)).id);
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

// --- Managing a team's labels (team settings) ---

/**
 * The team's own labels and groups (not inherited ones: those are managed on their own team), by
 * name, each with the number of live issues using it — any team's, since sub-teams use their
 * ancestors' labels — and when it was last applied to one of them. A group's are its labels'.
 */
export async function listTeamLabels(teamId: string, scope: Scope) {
  const own = await db
    .select()
    .from(labels)
    .where(and(eq(labels.teamId, teamId), ofWorkspaceTeam(labels.teamId, scope)))
    .orderBy(asc(sql`lower(${labels.name})`));
  const counts = own.length
    ? await db
        .select({
          labelId: issueLabels.labelId,
          count: sql<number>`count(*)`.mapWith(Number),
          lastAppliedAt: sql<Date | null>`max(${issueLabels.appliedAt})`.mapWith(
            (v: string | null) => (v ? new Date(v) : null),
          ),
        })
        .from(issueLabels)
        .innerJoin(issues, eq(issues.id, issueLabels.issueId))
        .where(
          and(
            inArray(
              issueLabels.labelId,
              own.map((l) => l.id),
            ),
            isNull(issues.deletedAt),
          ),
        )
        .groupBy(issueLabels.labelId)
    : [];
  const byLabel = new Map(counts.map((c) => [c.labelId, c]));
  const latest = (dates: (Date | null | undefined)[]) =>
    dates.reduce<Date | null>((a, d) => (d && (!a || d > a) ? d : a), null);
  return own.map((l) => {
    const members = l.isGroup ? own.filter((c) => c.parentId === l.id) : [l];
    return {
      ...l,
      issueCount: members.reduce((n, c) => n + (byLabel.get(c.id)?.count ?? 0), 0),
      lastAppliedAt: latest(members.map((c) => byLabel.get(c.id)?.lastAppliedAt)),
    };
  });
}

const COLOR = /^#[0-9a-f]{6}$/i;

function cleanLabelName(name: string) {
  const trimmed = name.trim();
  if (!trimmed) throw new BadRequestError('Label name is required');
  if (trimmed.length > 50) throw new BadRequestError('Label name is too long');
  return trimmed;
}

function cleanColor(color: string) {
  if (!COLOR.test(color)) throw new BadRequestError('Colors are written #rrggbb');
  return color.toLowerCase();
}

const cleanDescription = (description: string | null) => description?.trim() || null;

/** The team's labels, locked, so concurrent edits of one team's labels apply one at a time. */
const lockedLabels = (tx: Executor, teamId: string) =>
  tx.select().from(labels).where(eq(labels.teamId, teamId)).for('update');

/** Names are matched exactly when applied, but two that differ only in case would be confusing. */
function assertLabelNameFree(team: Label[], name: string, exceptId?: string) {
  const clash = team.find((l) => l.id !== exceptId && l.name.toLowerCase() === name.toLowerCase());
  if (clash) {
    throw new BadRequestError(
      `This team already has a ${clash.isGroup ? 'label group' : 'label'} named "${clash.name}"`,
    );
  }
}

/** `parentId` must name a group of the same team (groups hold labels, not other groups). */
function assertGroup(team: Label[], parentId: string) {
  const group = team.find((l) => l.id === parentId);
  if (!group?.isGroup) throw new BadRequestError('Pick a label group of this team');
  return group;
}

async function labelById(ex: Executor, id: string, scope: Scope) {
  const [label] = await ex
    .select()
    .from(labels)
    .where(and(eq(labels.id, id), ofWorkspaceTeam(labels.teamId, scope)));
  if (!label) throw new NotFoundError('Unknown label');
  return label;
}

/** A label (in `parentId`'s group, if given) or, with `isGroup`, an empty label group. */
export async function createLabel(
  input: {
    teamId: string;
    name: string;
    color?: string;
    description?: string | null;
    isGroup?: boolean;
    parentId?: string | null;
  },
  scope: Scope,
) {
  const name = cleanLabelName(input.name);
  return db.transaction(async (tx) => {
    const [team] = await tx
      .select({ id: teams.id })
      .from(teams)
      .where(and(eq(teams.id, input.teamId), inWorkspace(teams, scope)));
    if (!team) throw new BadRequestError('Unknown team');
    const own = await lockedLabels(tx, input.teamId);
    assertLabelNameFree(own, name);
    if (input.isGroup && input.parentId) {
      throw new BadRequestError('A label group cannot be inside another group');
    }
    if (input.parentId) assertGroup(own, input.parentId);
    const [created] = await tx
      .insert(labels)
      .values({
        teamId: input.teamId,
        name,
        color: input.color ? cleanColor(input.color) : undefined,
        description: cleanDescription(input.description ?? null),
        isGroup: input.isGroup ?? false,
        parentId: input.parentId ?? null,
      })
      .returning();
    return created!;
  });
}

/**
 * Renames, recolors, describes or (re)groups a label. Moving a label into a group is refused while
 * an issue also has another label of that group (it would hold two exclusive labels). A rename
 * announces the label's live issues, so Obsidian rewrites their notes' `labels:`; issues refer to
 * labels by id and history by name snapshots, so nothing else changes.
 */
export async function updateLabel(
  input: {
    id: string;
    name?: string;
    color?: string;
    description?: string | null;
    parentId?: string | null;
  },
  scope: Scope,
) {
  return db.transaction(async (tx) => {
    const current = await labelById(tx, input.id, scope);
    const own = await lockedLabels(tx, current.teamId);
    const set: Partial<Label> = {};
    if (input.name !== undefined) {
      set.name = cleanLabelName(input.name);
      assertLabelNameFree(own, set.name, current.id);
    }
    if (input.color !== undefined) set.color = cleanColor(input.color);
    if (input.description !== undefined) set.description = cleanDescription(input.description);
    if (input.parentId !== undefined && input.parentId !== current.parentId) {
      if (current.isGroup)
        throw new BadRequestError('A label group cannot be inside another group');
      if (input.parentId) {
        const group = assertGroup(own, input.parentId);
        const siblings = own.filter((l) => l.parentId === group.id).map((l) => l.id);
        if (siblings.length) {
          const mine = tx
            .select({ id: issueLabels.issueId })
            .from(issueLabels)
            .where(eq(issueLabels.labelId, current.id));
          const [clash] = await tx
            .select({ count: sql<number>`count(distinct ${issueLabels.issueId})`.mapWith(Number) })
            .from(issueLabels)
            .where(and(inArray(issueLabels.labelId, siblings), inArray(issueLabels.issueId, mine)));
          if (clash!.count > 0) {
            throw new BadRequestError(
              `${clash!.count === 1 ? '1 issue has' : `${clash!.count} issues have`} this label ` +
                `and another of "${group.name}": a group's labels are exclusive`,
            );
          }
        }
      }
      set.parentId = input.parentId;
    }
    if (!Object.keys(set).length) return current;
    const [updated] = await tx.update(labels).set(set).where(eq(labels.id, current.id)).returning();
    if (set.name && set.name !== current.name) {
      const affected = await tx
        .select({ id: issues.id })
        .from(issueLabels)
        .innerJoin(issues, eq(issues.id, issueLabels.issueId))
        .where(and(eq(issueLabels.labelId, current.id), isNull(issues.deletedAt)));
      for (const { id } of affected) await notifyIssue(tx, { type: 'upsert', id }, scope);
    }
    return updated!;
  });
}

/**
 * Deletes a label: it comes off its issues (trashed ones too) through the history, like any label
 * change, and off recurring templates. Deleting a group keeps its labels, ungrouped.
 */
export async function deleteLabel(id: string, actor: Actor) {
  await db.transaction(async (tx) => {
    const current = await labelById(tx, id, actor);
    await lockedLabels(tx, current.teamId);
    if (current.isGroup) {
      await tx.update(labels).set({ parentId: null }).where(eq(labels.parentId, current.id));
    } else {
      const affected = await tx
        .select({ id: issues.id, deletedAt: issues.deletedAt })
        .from(issueLabels)
        .innerJoin(issues, eq(issues.id, issueLabels.issueId))
        .where(eq(issueLabels.labelId, current.id));
      for (const issue of affected) {
        const before = await snapshotIssue(tx, issue.id);
        await tx
          .delete(issueLabels)
          .where(and(eq(issueLabels.issueId, issue.id), eq(issueLabels.labelId, current.id)));
        await tx.update(issues).set({ updatedAt: new Date() }).where(eq(issues.id, issue.id));
        await recordChanges(tx, issue.id, before, actor);
        if (!issue.deletedAt) await notifyIssue(tx, { type: 'upsert', id: issue.id }, actor);
      }
    }
    await tx.delete(labels).where(eq(labels.id, current.id));
  });
}
