import { generateText, Output, type LanguageModel } from 'ai';
import { and, desc, eq, inArray, isNull, ne, notInArray, sql } from 'drizzle-orm';
import { db, schema } from '../db';
import { env } from '../env';
import { suggestionConfig, suggestionModel } from '../lib/agent-model';
import { getIssue } from './issues';
import { listLabelsFor } from './labels';
import type { Scope, Viewer } from './scope';
import { inWorkspace } from './scoped';
import { listTeams } from './teams';
import { personIn, type SessionUser } from './users';
import {
  buildSuggestionPrompt,
  inputHash,
  normalizeSuggestions,
  searchTerms,
  suggestionOutput,
  type Normalized,
  type PromptCandidate,
  type PromptTeam,
} from './triage-suggestions-core';

const { issues, labels, teams, triageSuggestions, workflowStates } = schema;

/*
 * Triage suggestions (OpenSpec: triage-suggestions): a language model suggests the team (unrouted
 * issues), labels and likely duplicates for an issue in triage. Computed the first time the issue is
 * shown, outside any transaction, cached per `input_hash` (title, description, team), and checked
 * against what really exists (`normalizeSuggestions`). Applying one is the web's ordinary actions.
 */

const TIMEOUT_MS = 120_000; // a local model took ~78s in the provider check (design.md)
const EXAMPLES_PER_TEAM = 5;
const CANDIDATES = 15;

export type Suggestions =
  | { available: false; reason: string }
  | { available: true; status: 'failed'; error: string }
  | {
      available: true;
      status: 'ready';
      team: { id: string; key: string; name: string; reason: string } | null;
      labels: { name: string; reason: string }[];
      duplicates: { issueId: string; identifier: string; title: string; reason: string }[];
    };

/** Tests pass a mock model; otherwise it comes from the agent's settings. */
type Deps = { model?: LanguageModel; provider?: typeof env.AGENT_PROVIDER };

function modelFor(
  deps: Deps,
  viewer: SessionUser | null,
): { model: LanguageModel; name: string } | { reason: string; cachedOnly?: true } {
  const config = suggestionConfig(env);
  if (!deps.model && !config.available) return { reason: config.reason };
  // Claude Code runs on the server owner's personal plan, so only they set it going.
  if ((deps.provider ?? env.AGENT_PROVIDER) === 'claude-code' && !viewer?.isServerOwner) {
    return {
      reason: "New triage suggestions run on the server owner's own Claude plan",
      cachedOnly: true,
    };
  }
  if (deps.model) {
    const name = typeof deps.model === 'string' ? deps.model : deps.model.modelId;
    return { model: deps.model, name };
  }
  if (!config.available) return { reason: config.reason };
  return { model: suggestionModel(env, config), name: `${config.provider}:${config.model}` };
}

/** Open, live issues (not this one) whose words overlap this issue's — the duplicate shortlist. */
async function duplicateCandidates(
  issue: { id: string; title: string; description: string | null },
  scope: Scope,
) {
  const terms = searchTerms(issue.title, issue.description);
  if (!terms) return [];
  const doc = sql`to_tsvector('simple', ${issues.title} || ' ' || coalesce(${issues.description}, ''))`;
  const query = sql`to_tsquery('simple', ${terms})`;
  return db
    .select({
      issueId: issues.id,
      identifier: sql<string>`${teams.key} || '-' || ${issues.number}`,
      title: issues.title,
    })
    .from(issues)
    .innerJoin(teams, eq(teams.id, issues.teamId))
    .innerJoin(workflowStates, eq(workflowStates.id, issues.stateId))
    .where(
      and(
        inWorkspace(issues, scope),
        sql`${doc} @@ ${query}`,
        ne(issues.id, issue.id),
        isNull(issues.deletedAt),
        notInArray(workflowStates.type, ['completed', 'canceled']),
      ),
    )
    .orderBy(desc(sql`ts_rank(${doc}, ${query})`))
    .limit(CANDIDATES);
}

/** Each regular team with a few recent titles, so the model can tell what goes where. */
async function teamsForPrompt(scope: Scope): Promise<(PromptTeam & { id: string })[]> {
  const all = await listTeams(scope);
  const byId = new Map(all.map((t) => [t.id, t]));
  // Up to 5 per team (a window, not one shared LIMIT: a busy team must not crowd out quiet ones).
  const ranked = db
    .select({
      teamId: issues.teamId,
      title: issues.title,
      rank: sql<number>`row_number() over (partition by ${issues.teamId} order by ${issues.createdAt} desc)`.as(
        'rank',
      ),
    })
    .from(issues)
    .innerJoin(workflowStates, eq(workflowStates.id, issues.stateId))
    .where(
      and(
        inArray(
          issues.teamId,
          all.map((t) => t.id),
        ),
        isNull(issues.deletedAt),
        ne(workflowStates.type, 'triage'),
      ),
    )
    .as('ranked');
  const recent = all.length
    ? await db
        .select({ teamId: ranked.teamId, title: ranked.title })
        .from(ranked)
        .where(sql`${ranked.rank} <= ${EXAMPLES_PER_TEAM}`)
        .orderBy(ranked.rank)
    : [];
  return all.map((t) => ({
    id: t.id,
    key: t.key,
    name: t.name,
    parent: t.parentId ? (byId.get(t.parentId)?.name ?? null) : null,
    examples: recent
      .filter((r) => r.teamId === t.id)
      .slice(0, EXAMPLES_PER_TEAM)
      .map((r) => r.title),
  }));
}

/** Every regular team's applicable labels, for an unrouted issue (with their team's key). */
async function labelsByTeam(scope: Scope) {
  return db
    .select({ name: labels.name, description: labels.description, teamKey: teams.key })
    .from(labels)
    .innerJoin(teams, eq(teams.id, labels.teamId))
    .where(and(inWorkspace(teams, scope), eq(teams.kind, 'team'), eq(labels.isGroup, false)));
}

async function compute(
  issue: Awaited<ReturnType<typeof getIssue>>,
  hash: string,
  model: { model: LanguageModel; name: string },
  scope: Scope,
) {
  const unrouted = issue.team.kind === 'intake';
  const teamRows = unrouted ? await teamsForPrompt(scope) : null;
  const offeredLabels = unrouted
    ? await labelsByTeam(scope)
    : (await listLabelsFor(db, issue.team.id, scope))
        .filter((l) => !l.isGroup)
        .map((l) => ({ name: l.name, description: l.description }));
  const candidates = await duplicateCandidates(issue, scope);
  const issueLabels = issue.labels.map((l) => l.name);

  let row: typeof triageSuggestions.$inferInsert;
  try {
    const { system, prompt } = buildSuggestionPrompt({
      issue: { title: issue.title, description: issue.description, labels: issueLabels },
      teams: teamRows,
      labels: offeredLabels,
      candidates: candidates as PromptCandidate[],
    });
    const { output } = await generateText({
      model: model.model,
      output: Output.object({ schema: suggestionOutput }),
      temperature: 0,
      abortSignal: AbortSignal.timeout(TIMEOUT_MS),
      system,
      prompt,
    });
    if (!output) throw new Error('The model returned no suggestions');
    const n: Normalized = normalizeSuggestions(output, {
      teams: teamRows,
      labels: offeredLabels,
      candidates,
      issueLabels,
    });
    row = {
      issueId: issue.id,
      inputHash: hash,
      status: 'ready',
      teamId: n.team?.id ?? null,
      teamReason: n.team?.reason ?? null,
      labels: n.labels,
      duplicates: n.duplicates.map(({ issueId, reason }) => ({ issueId, reason })),
      error: null,
      model: model.name,
      createdAt: new Date(),
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    row = {
      issueId: issue.id,
      inputHash: hash,
      status: 'failed',
      teamId: null,
      teamReason: null,
      labels: [],
      duplicates: [],
      error: message.slice(0, 500),
      model: model.name,
      createdAt: new Date(),
    };
  }
  const { issueId: _id, ...update } = row;
  try {
    const [saved] = await db
      .insert(triageSuggestions)
      .values(row)
      .onConflictDoUpdate({ target: triageSuggestions.issueId, set: update })
      .returning();
    return saved ?? null;
  } catch (err) {
    // The issue was purged while the model thought (foreign key): nothing to cache.
    const e = err as { code?: string; cause?: { code?: string } };
    if ((e.cause?.code ?? e.code) !== '23503') throw err;
    return null;
  }
}

/** One model call per issue version at a time, shared by concurrent requests in this process. */
const inFlight = new Map<string, Promise<typeof triageSuggestions.$inferSelect | null>>();

/**
 * The suggestions for an issue in triage, computed (once per version) if needed. `refresh` retries a
 * failed computation. Someone who may not run the model still sees the ones already computed, and only
 * the server owner sees the model's own error. Filtered at read time: applied labels, a routed issue,
 * closed duplicates and a dismissal no longer show.
 */
export async function getSuggestions(
  ref: string,
  scope: Viewer,
  { refresh = false }: { refresh?: boolean } = {},
  deps: Deps = {},
): Promise<Suggestions> {
  const issue = await getIssue(ref, scope);
  if (issue.state.type !== 'triage') {
    return { available: false, reason: `${issue.identifier} is not in triage` };
  }
  const viewer = scope.userId ? await personIn(scope.userId, scope) : null;
  const model = modelFor(deps, viewer);

  const hash = inputHash({
    title: issue.title,
    description: issue.description,
    teamId: issue.team.id,
  });
  const cached = async () => {
    const [row] = await db
      .select()
      .from(triageSuggestions)
      .where(eq(triageSuggestions.issueId, issue.id));
    return row?.inputHash === hash ? row : undefined;
  };
  let row = await cached();
  if ('reason' in model && !(model.cachedOnly && row?.status === 'ready')) {
    return { available: false, reason: model.reason };
  }
  if (!('reason' in model) && (!row || (refresh && row.status === 'failed'))) {
    const key = `${issue.id}:${hash}`;
    let job = inFlight.get(key);
    if (!job) {
      job = compute(issue, hash, model, scope).finally(() => inFlight.delete(key));
      inFlight.set(key, job);
    }
    // This version's own result, not a re-read: a newer version stored meanwhile (an edit in
    // another tab) would otherwise look like no result at all.
    row = (await job) ?? undefined;
  }
  if (!row) return { available: false, reason: `${issue.identifier} was deleted` };
  if (row.status === 'failed') {
    return {
      available: true,
      status: 'failed',
      error: (viewer?.isServerOwner && row.error) || 'The model failed',
    };
  }
  return present(issue, row, scope);
}

async function present(
  issue: Awaited<ReturnType<typeof getIssue>>,
  row: typeof triageSuggestions.$inferSelect,
  scope: Scope,
): Promise<Suggestions> {
  const empty = { available: true as const, status: 'ready' as const };
  if (row.dismissedHash === row.inputHash)
    return { ...empty, team: null, labels: [], duplicates: [] };

  const unrouted = issue.team.kind === 'intake';
  const [team] =
    unrouted && row.teamId
      ? await db
          .select({ id: teams.id, key: teams.key, name: teams.name })
          .from(teams)
          .where(and(eq(teams.id, row.teamId), inWorkspace(teams, scope), eq(teams.kind, 'team')))
      : [];
  const has = new Set(issue.labels.map((l) => l.name.toLowerCase()));
  const dupIds = row.duplicates.map((d) => d.issueId);
  const open = dupIds.length
    ? await db
        .select({
          id: issues.id,
          identifier: sql<string>`${teams.key} || '-' || ${issues.number}`,
          title: issues.title,
        })
        .from(issues)
        .innerJoin(teams, eq(teams.id, issues.teamId))
        .innerJoin(workflowStates, eq(workflowStates.id, issues.stateId))
        .where(
          and(
            inArray(issues.id, dupIds),
            inWorkspace(issues, scope),
            isNull(issues.deletedAt),
            notInArray(workflowStates.type, ['completed', 'canceled']),
          ),
        )
    : [];
  const openById = new Map(open.map((o) => [o.id, o]));
  return {
    ...empty,
    team: team ? { ...team, reason: row.teamReason ?? '' } : null,
    // An unrouted issue's labels go with its team suggestion (applied together); none without it.
    labels: unrouted && !team ? [] : row.labels.filter((l) => !has.has(l.name.toLowerCase())),
    duplicates: row.duplicates.flatMap((d) => {
      const o = openById.get(d.issueId);
      return o
        ? [{ issueId: o.id, identifier: o.identifier, title: o.title, reason: d.reason }]
        : [];
    }),
  };
}

/** Hides the issue's current suggestions until its title, description or team changes. */
export async function dismissSuggestions(ref: string, scope: Viewer) {
  const issue = await getIssue(ref, scope);
  await db
    .update(triageSuggestions)
    .set({ dismissedHash: sql`${triageSuggestions.inputHash}` })
    .where(eq(triageSuggestions.issueId, issue.id));
}
