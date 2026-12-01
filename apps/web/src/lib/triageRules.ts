// Triage rules, the pure web part: how a rule reads in one line (Settings, team settings).
import { PRIORITIES } from './meta';

export type RuleCondition =
  | { field: 'source'; anyOf: string[] }
  | { field: 'text'; in: 'title' | 'description' | 'either'; anyOf: string[] }
  | { field: 'labels'; op: 'any' | 'none'; anyOf: string[] }
  | { field: 'priority'; anyOf: number[] };

/** An action as `triageRule.list` returns it: ids plus the names they point at (null = gone). */
export type RuleAction =
  | { type: 'route'; teamId?: string; teamName?: string | null }
  | { type: 'addLabels'; names: string[] }
  | { type: 'priority'; value: number }
  | { type: 'assignee'; assigneeId?: string | null; assigneeName?: string | null }
  | { type: 'project'; projectId?: string | null; projectName?: string | null }
  | { type: 'accept'; stateId?: string; stateName?: string | null };

/** Who created an issue, as a rule's "source" condition names them. */
export const SOURCE_LABELS: Record<string, string> = {
  mcp: 'Claude',
  'agent-chat': 'Agent',
  generic: 'Generic webhook',
  user: 'You',
  obsidian: 'Obsidian',
};

export const sourceLabel = (s: string) =>
  SOURCE_LABELS[s] ?? s.charAt(0).toUpperCase() + s.slice(1);

const priorityName = (n: number) => PRIORITIES.find((p) => p.value === n)?.label ?? String(n);

/** "a", "a or b", "a, b or c" */
export function either(items: string[], word = 'or') {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} ${word} ${items.at(-1)}`;
}

const quoted = (xs: string[]) => xs.map((x) => `“${x}”`);

export function describeCondition(c: RuleCondition): string {
  switch (c.field) {
    case 'source':
      return `from ${either(c.anyOf.map(sourceLabel))}`;
    case 'text': {
      const where = c.in === 'either' ? 'title or description' : c.in;
      return `${where} contains ${either(quoted(c.anyOf))}`;
    }
    case 'labels':
      return c.op === 'none'
        ? `has none of ${either(c.anyOf, 'and')}`
        : `labeled ${either(c.anyOf)}`;
    case 'priority':
      return `priority ${either(c.anyOf.map(priorityName))}`;
  }
}

export function describeAction(a: RuleAction): string {
  switch (a.type) {
    case 'route':
      return `route to ${a.teamName ?? 'a deleted team'}`;
    case 'addLabels':
      return `label ${either(a.names, 'and')}`;
    case 'priority':
      return `priority ${priorityName(a.value)}`;
    case 'assignee':
      return a.assigneeId ? `assign ${a.assigneeName ?? 'a removed assignee'}` : 'unassign';
    case 'project':
      return a.projectId ? `project ${a.projectName ?? 'a deleted project'}` : 'no project';
    case 'accept':
      return a.stateId ? `accept into ${a.stateName ?? 'a deleted status'}` : 'accept';
  }
}

/** "From Claude · title contains “buy” → accept, label Groceries" */
export function describeRule(rule: { conditions: RuleCondition[]; actions: RuleAction[] }) {
  const when = rule.conditions.length
    ? rule.conditions.map(describeCondition).join(' · ')
    : 'every issue';
  const then = rule.actions.map(describeAction).join(', ');
  const text = `${when} → ${then}`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}
