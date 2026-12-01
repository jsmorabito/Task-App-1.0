// Triage rules, the pure part: does a rule match an issue, and what do a queue's rules do to it.
// No database: `services/triage-rules.ts` loads the facts, applies the plan and records conflicts.
import type { TriageAction, TriageCondition } from '../db/schema';

/** What a rule can test about an issue. `source` is who created it; labels are names. */
export type RuleFacts = {
  source: string;
  title: string;
  description: string | null;
  labels: string[];
  priority: number;
};

export type RuleLike = {
  id: string;
  enabled: boolean;
  conditions: TriageCondition[];
  actions: TriageAction[];
};

/** A single-valued property a rule can set: the first rule to set it wins. */
export type RuleField = 'priority' | 'assignee' | 'project' | 'status' | 'team';

export type RuleConflict = {
  ruleId: string;
  field: RuleField;
  /** The value that was kept (an earlier rule's) and the one that was skipped. */
  kept: unknown;
  skipped: unknown;
};

export type RulePlan = {
  /** Rules that matched, in order (a route ends the walk, so later ones aren't listed). */
  matched: string[];
  addLabels: string[];
  priority?: number;
  assigneeId?: string | null;
  projectId?: string | null;
  /** Leave triage: `stateId` null = the team's default status (or the destination's, with a route). */
  accept?: { stateId: string | null };
  route?: { teamId: string; ruleId: string };
  conflicts: RuleConflict[];
};

const lower = (s: string) => s.toLowerCase();

function holds(c: TriageCondition, f: RuleFacts): boolean {
  switch (c.field) {
    case 'source':
      return c.anyOf.some((s) => lower(s) === lower(f.source));
    case 'text': {
      const haystacks =
        c.in === 'title'
          ? [f.title]
          : c.in === 'description'
            ? [f.description ?? '']
            : [f.title, f.description ?? ''];
      return c.anyOf.some((needle) => haystacks.some((h) => lower(h).includes(lower(needle))));
    }
    case 'labels': {
      const has = new Set(f.labels.map(lower));
      const any = c.anyOf.some((l) => has.has(lower(l)));
      return c.op === 'none' ? !any : any;
    }
    case 'priority':
      return c.anyOf.includes(f.priority);
  }
}

/** All conditions hold (any of each one's values); no conditions = every issue. */
export const matches = (rule: RuleLike, facts: RuleFacts) =>
  rule.enabled && rule.conditions.every((c) => holds(c, facts));

/**
 * Walks a queue's rules top to bottom. Every matching rule applies: labels add up; priority,
 * assignee, project and status go to the first rule that sets them (a later different value is a
 * conflict); a route ends the walk after its rule.
 */
export function plan(rules: RuleLike[], facts: RuleFacts): RulePlan {
  const out: RulePlan = { matched: [], addLabels: [], conflicts: [] };
  const seenLabels = new Set<string>();
  let acceptedBy: string | undefined;
  const setOnce = <K extends 'priority' | 'assigneeId' | 'projectId' | 'accept'>(
    ruleId: string,
    key: K,
    field: RuleField,
    value: NonNullable<RulePlan[K]> | null,
  ) => {
    if (out[key] === undefined) {
      (out as Record<string, unknown>)[key] = value;
      return;
    }
    const kept = key === 'accept' ? (out.accept?.stateId ?? null) : out[key];
    const skipped = key === 'accept' ? ((value as RulePlan['accept'])?.stateId ?? null) : value;
    if (kept !== skipped) out.conflicts.push({ ruleId, field, kept, skipped });
  };

  for (const rule of rules) {
    if (!matches(rule, facts)) continue;
    out.matched.push(rule.id);
    let route: string | undefined;
    for (const a of rule.actions) {
      switch (a.type) {
        case 'addLabels':
          for (const name of a.names) {
            if (seenLabels.has(lower(name))) continue;
            seenLabels.add(lower(name));
            out.addLabels.push(name);
          }
          break;
        case 'priority':
          setOnce(rule.id, 'priority', 'priority', a.value);
          break;
        case 'assignee':
          setOnce(rule.id, 'assigneeId', 'assignee', a.assigneeId);
          break;
        case 'project':
          setOnce(rule.id, 'projectId', 'project', a.projectId);
          break;
        case 'accept':
          setOnce(rule.id, 'accept', 'status', { stateId: a.stateId ?? null });
          acceptedBy ??= rule.id;
          break;
        case 'route':
          route ??= a.teamId;
          break;
      }
    }
    if (route) {
      // An earlier rule already accepted it here: that decision stands, the route is a conflict
      // (an accept in the routing rule itself means "accept it there").
      if (acceptedBy && acceptedBy !== rule.id) {
        out.conflicts.push({ ruleId: rule.id, field: 'team', kept: null, skipped: route });
      } else out.route = { teamId: route, ruleId: rule.id };
      break;
    }
  }
  return out;
}
