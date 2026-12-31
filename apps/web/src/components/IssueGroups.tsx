import { STATE_TYPE_ORDER } from '../lib/meta';
import type { IssueListItem } from '../lib/trpc';
import type { useListNavigation } from '../lib/useListNavigation';
import { StatusIcon } from './Icons';
import { IssueRow } from './IssueRow';

export type IssueGroup = {
  name: string;
  type: IssueListItem['state']['type'];
  items: IssueListItem[];
};

/** Grouped by status name + type, so teams that share a status name share a header. */
export function groupByStatus(issues: IssueListItem[]): IssueGroup[] {
  const byKey = new Map<string, IssueGroup>();
  for (const issue of issues) {
    const { name, type } = issue.state;
    const key = `${type}:${name}`;
    const group = byKey.get(key) ?? { name, type, items: [] };
    group.items.push(issue);
    byKey.set(key, group);
  }
  return [...byKey.values()].sort(
    (a, b) => STATE_TYPE_ORDER.indexOf(a.type) - STATE_TYPE_ORDER.indexOf(b.type),
  );
}

export function IssueGroups({
  groups,
  nav,
  onPatch,
}: {
  groups: IssueGroup[];
  nav: ReturnType<typeof useListNavigation>;
  onPatch: (id: string, patch: { stateId?: string; priority?: number }) => void;
}) {
  return groups.map((group) => (
    <section key={`${group.type}:${group.name}`}>
      <div className="flex h-8 items-center gap-2 bg-panel px-4 text-sm font-medium">
        <StatusIcon type={group.type} />
        {group.name}
        <span className="text-muted-foreground">{group.items.length}</span>
      </div>
      {group.items.map((issue, i) => (
        <IssueRow key={issue.id} issue={issue} nav={nav} onPatch={onPatch} first={i === 0} />
      ))}
    </section>
  ));
}
