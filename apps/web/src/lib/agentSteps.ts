// How an agent tool call reads in the chat panel: "Updated TSK-12", with a link to the record.

const PAST: Record<string, string> = {
  create: 'Created',
  update: 'Updated',
  add: 'Added',
  remove: 'Removed',
  set: 'Set',
  clear: 'Cleared',
  list: 'Listed',
  get: 'Read',
  rename: 'Renamed',
  reorder: 'Reordered',
  post: 'Posted',
};

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec | null => (v && typeof v === 'object' ? (v as Rec) : null);
const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);

/** "Updated TSK-12" with a link, from a tool's name, input and output. */
export function describeStep(
  name: string,
  input: unknown,
  output: unknown,
): { verb: string; target?: string; href?: string } {
  const [first = '', ...rest] = name.split('_');
  const verb = `${PAST[first] ?? first.charAt(0).toUpperCase() + first.slice(1)} ${rest.join(' ')}`;
  const out = rec(output);
  const inp = rec(input);
  if (Array.isArray(output)) return { verb, target: `(${output.length})` };
  const identifier =
    str(out?.identifier) ?? (name.includes('issue') || inp?.ref ? str(inp?.ref) : undefined);
  if (identifier && /^[A-Za-z][A-Za-z0-9]*-\d+$/.test(identifier)) {
    return { verb, target: identifier, href: `/issue/${identifier}` };
  }
  const label = str(out?.name) ?? str(out?.title);
  // A project or initiative tool about the record itself: its own id (output, else input).
  const own = /^(?:create|get|update)_(project|initiative)$/.exec(name);
  if (own) {
    const id = str(out?.id) ?? str(inp?.id);
    return { verb, target: label ?? own[1], href: id && `/${own[1]}/${id}` };
  }
  // Anything else names its project/initiative in the input (an update's or comment's own id in the
  // output is not a page): post_project_update, add_project_to_initiative, create_milestone, …
  const initiativeId = str(inp?.initiativeId);
  if (initiativeId) return { verb, target: 'initiative', href: `/initiative/${initiativeId}` };
  const projectId = str(inp?.projectId);
  if (projectId) return { verb, target: 'project', href: `/project/${projectId}` };
  return { verb, target: label };
}
