// Triage suggestions, the pure part: the cache key, the duplicate search terms, the prompt, and
// checking the model's answer against what really exists. No database, no model
// (`services/triage-suggestions.ts` does those).
import { createHash } from 'node:crypto';
import { z } from 'zod';

/** What invalidates suggestions: the text and the team. Not labels (applying one must not recompute). */
export const inputHash = (issue: { title: string; description: string | null; teamId: string }) =>
  createHash('sha256')
    .update(JSON.stringify([issue.title, issue.description ?? '', issue.teamId]))
    .digest('hex');

// Common words that would match everything. Short and English: titles are short and mostly English.
const STOPWORDS = new Set(
  (
    'a an and are as at be but by can do for from has have i if in into is it its me my no not of ' +
    'on or our so that the their them then there these this to up was we were what when where ' +
    'which who why will with you your about after again all also any been before being both ' +
    'could did does each few how just more most new now only other out over same should some ' +
    'such than too very would'
  ).split(' '),
);

/**
 * The OR-query (for `to_tsquery('simple', …)`) that finds possible duplicates: the title's words and
 * the description's first 50, lowercased, stopwords and 1-letter words out, at most 30 terms. Only
 * letters and digits survive, so the result is always a valid tsquery. Empty = nothing to search.
 */
export function searchTerms(title: string, description: string | null): string {
  const words = [
    ...title.toLowerCase().split(/[^\p{L}\p{N}]+/u),
    ...(description ?? '')
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .slice(0, 50),
  ];
  const terms = [...new Set(words.filter((w) => w.length > 1 && !STOPWORDS.has(w)))].slice(0, 30);
  return terms.join(' | ');
}

export type PromptTeam = { key: string; name: string; parent: string | null; examples: string[] };
export type PromptLabel = { name: string; description: string | null; teamKey?: string };
export type PromptCandidate = { identifier: string; title: string };

const MAX_TEXT = 4000;
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

/** The system and user messages. `teams` is only given for an unrouted issue. */
export function buildSuggestionPrompt(input: {
  issue: { title: string; description: string | null; labels: string[] };
  teams: PromptTeam[] | null;
  labels: PromptLabel[];
  candidates: PromptCandidate[];
}) {
  const system = [
    'You help triage issues in a personal task tracker. Suggest only what clearly fits.',
    'Suggest nothing rather than guess: an empty list or a null team is a good answer.',
    input.teams
      ? 'team: the key of the one team this issue belongs to, from the team list, or null.'
      : 'team: always null (the issue already has a team).',
    'labels: at most 3, only names from the label list, never one the issue already has.',
    'duplicates: at most 3, only identifiers from the candidate list, and only when the issue asks for the same thing as that issue.',
    'Each reason: one short sentence.',
  ].join('\n');
  const parts = [
    `Issue title: ${clip(input.issue.title, 500)}`,
    `Issue description: ${input.issue.description ? clip(input.issue.description, MAX_TEXT) : '(none)'}`,
    `Labels it already has: ${input.issue.labels.join(', ') || '(none)'}`,
  ];
  if (input.teams) {
    parts.push(
      'Teams (key: name, then recent issue titles):',
      ...input.teams.map(
        (t) =>
          `- ${t.key}: ${t.name}${t.parent ? ` (under ${t.parent})` : ''}` +
          (t.examples.length ? `\n  e.g. ${t.examples.map((e) => clip(e, 80)).join(' / ')}` : ''),
      ),
    );
  }
  parts.push(
    'Labels:',
    ...(input.labels.length
      ? input.labels.map(
          (l) =>
            `- ${l.name}${l.teamKey ? ` [${l.teamKey}]` : ''}${l.description ? `: ${clip(l.description, 120)}` : ''}`,
        )
      : ['(none)']),
    'Duplicate candidates (identifier: title):',
    ...(input.candidates.length
      ? input.candidates.map((c) => `- ${c.identifier}: ${clip(c.title, 120)}`)
      : ['(none)']),
  );
  return { system, prompt: parts.join('\n') };
}

/** What the model must return (`Output.object`). Loose on purpose: `normalizeSuggestions` decides. */
export const suggestionOutput = z.object({
  team: z.object({ key: z.string(), reason: z.string() }).nullable(),
  labels: z.array(z.object({ name: z.string(), reason: z.string() })),
  duplicates: z.array(z.object({ identifier: z.string(), reason: z.string() })),
});
export type SuggestionOutput = z.infer<typeof suggestionOutput>;

export type Normalized = {
  team: { id: string; key: string; reason: string } | null;
  labels: { name: string; reason: string }[];
  duplicates: { issueId: string; identifier: string; reason: string }[];
};

const MAX_EACH = 3;
const reason = (s: string) => clip(s.trim().replace(/\s+/g, ' '), 200);
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Keeps only what is real: a team among `teams` (only when one was asked for), labels among those
 * offered (for the suggested team, when labels are per team; none for an unrouted issue without a
 * team suggestion) and not already on the issue,
 * duplicates among the candidates. Names come back in their real spelling; at most 3 of each.
 */
export function normalizeSuggestions(
  output: SuggestionOutput,
  offered: {
    teams: { id: string; key: string }[] | null;
    labels: PromptLabel[];
    candidates: { issueId: string; identifier: string }[];
    issueLabels: string[];
  },
): Normalized {
  const t =
    offered.teams && output.team
      ? offered.teams.find((x) => same(x.key, output.team!.key))
      : undefined;
  const team =
    t && output.team ? { id: t.id, key: t.key, reason: reason(output.team.reason) } : null;

  // An unrouted issue's labels only make sense in the team it goes to: no team, no labels (they
  // would otherwise be created in the hidden intake team).
  const labels: Normalized['labels'] = [];
  for (const l of offered.teams && !team ? [] : output.labels) {
    const real = offered.labels.find(
      (x) => same(x.name, l.name) && (!x.teamKey || !team || x.teamKey === team.key),
    );
    if (!real) continue;
    if (offered.issueLabels.some((x) => same(x, real.name))) continue;
    if (labels.some((x) => same(x.name, real.name))) continue;
    labels.push({ name: real.name, reason: reason(l.reason) });
    if (labels.length === MAX_EACH) break;
  }

  const duplicates: Normalized['duplicates'] = [];
  for (const d of output.duplicates) {
    const real = offered.candidates.find((c) => same(c.identifier, d.identifier));
    if (!real || duplicates.some((x) => x.issueId === real.issueId)) continue;
    duplicates.push({
      issueId: real.issueId,
      identifier: real.identifier,
      reason: reason(d.reason),
    });
    if (duplicates.length === MAX_EACH) break;
  }
  return { team, labels, duplicates };
}
