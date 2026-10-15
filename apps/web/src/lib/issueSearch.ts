/**
 * Issue search shared by the command palette and the relation dialog (`IssueRelations.tsx`).
 * Search rows carry `"<IDENTIFIER> <title>"` as their value; see `rank`.
 */

/** A complete issue identifier: team key, dash, number (e.g. TSK-812). */
export const IDENTIFIER = /^[a-z][a-z0-9]*-\d+$/i;

const ISSUE_VALUE = /^([a-z][a-z0-9]*-\d+) /i;

/** The value an issue row is ranked by. */
export const issueValue = (issue: { identifier: string; title: string }) =>
  `${issue.identifier} ${issue.title}`;

/**
 * cmdk's default scoring is fuzzy: it matches any string containing the query's letters in order,
 * so "sett" would list half the commands and "tsk-99" would put TSK-191 first. Rank in tiers
 * instead, and treat anything that isn't a plain text match as no match: exact issue identifier,
 * identifier prefix, label prefix, the query anywhere, then every word of the query somewhere.
 */
export function rank(value: string, search: string, keywords: string[] = []): number {
  if (value.startsWith('Go to ')) return 1; // only rendered when the query is an identifier
  const query = search.trim().toLowerCase();
  const text = value.toLowerCase();

  const id = ISSUE_VALUE.exec(value)?.[1]?.toLowerCase();
  if (id === query) return 1;
  if (id?.startsWith(query)) return 0.9;
  if (text.startsWith(query)) return 0.9;

  const haystack = [text, ...keywords.map((k) => k.toLowerCase())].join(' ');
  if (haystack.includes(query)) return 0.7;
  return query.split(/\s+/).every((word) => haystack.includes(word)) ? 0.5 : 0;
}
