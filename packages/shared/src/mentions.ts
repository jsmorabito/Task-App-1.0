/**
 * A mention is an ordinary Markdown link to a page of the app: `[TSK-1](/issue/TSK-1)`, or
 * `[@Sam](/person/<assignee id>)` for a colleague, which puts the comment in their inbox.
 */
export type MentionKind = 'issue' | 'project' | 'initiative' | 'person';
export type MentionPart = { text: string } | { kind: MentionKind; ref: string; label: string };

// The lengths are bounded because the server runs this on whatever people post: without a limit, a long
// text of nothing but brackets takes time that grows with its square.
const MENTION =
  /(?<!!)\[((?:\\.|[^[\]\\\n]){1,500})\]\(\/(issue|project|initiative|person)\/([^\s)]{1,200})\)/g;

/** The text and the mentions in it, in order. */
export function splitMentions(text: string): MentionPart[] {
  const parts: MentionPart[] = [];
  let end = 0;
  for (const match of text.matchAll(MENTION)) {
    if (match.index > end) parts.push({ text: text.slice(end, match.index) });
    parts.push({
      kind: match[2] as MentionKind,
      ref: match[3]!,
      label: match[1]!.replace(/\\([[\]\\])/g, '$1'),
    });
    end = match.index + match[0].length;
  }
  if (end < text.length) parts.push({ text: text.slice(end) });
  return parts;
}

/** The people mentioned, by assignee id, each once. Whether they exist is for the caller to check. */
export function mentionedPeople(text: string): string[] {
  const ids = splitMentions(text).flatMap((part) =>
    'kind' in part &&
    part.kind === 'person' &&
    /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(part.ref)
      ? [part.ref.toLowerCase()]
      : [],
  );
  return [...new Set(ids)];
}

/** For a one-line preview: mentions by name, without their addresses. */
export const nameMentions = (text: string) =>
  splitMentions(text)
    .map((part) => ('kind' in part ? part.label : part.text))
    .join('');
