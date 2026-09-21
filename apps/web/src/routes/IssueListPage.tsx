import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { Link, useParams } from 'react-router';
import { PriorityIcon, StatusIcon } from '../components/Icons';
import { ViewSwitch } from '../components/ViewSwitch';
import { STATE_TYPE_ORDER } from '../lib/meta';
import { useTRPC, type IssueListItem } from '../lib/trpc';

type Group = {
  name: string;
  type: IssueListItem['state']['type'];
  color: string;
  items: IssueListItem[];
};

export function IssueListPage() {
  const trpc = useTRPC();
  const { teamKey } = useParams();
  const { data: issues, isPending, error } = useQuery(trpc.issue.list.queryOptions({ teamKey }));

  // Group by status name+type so teams that share a status name share a header.
  const groups = useMemo(() => {
    const byKey = new Map<string, Group>();
    for (const issue of issues ?? []) {
      const { name, type, color } = issue.state;
      const key = `${type}:${name}`;
      const group = byKey.get(key) ?? { name, type, color, items: [] };
      group.items.push(issue);
      byKey.set(key, group);
    }
    return [...byKey.values()].sort(
      (a, b) => STATE_TYPE_ORDER.indexOf(a.type) - STATE_TYPE_ORDER.indexOf(b.type),
    );
  }, [issues]);

  return (
    <div className="mx-auto max-w-4xl">
      <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-border bg-bg/90 px-6 py-3 backdrop-blur">
        <h1 className="text-sm font-medium">{teamKey ? `${teamKey} issues` : 'All issues'}</h1>
        <ViewSwitch teamKey={teamKey} />
      </header>

      {error && <p className="p-6 text-sm text-danger">Couldn't load issues: {error.message}</p>}
      {isPending && <p className="p-6 text-sm text-muted">Loading…</p>}
      {issues?.length === 0 && (
        <p className="p-6 text-sm text-muted">
          No issues yet. Press <kbd className="rounded border border-border px-1 font-mono">C</kbd>{' '}
          to create one.
        </p>
      )}

      {groups.map((group) => (
        <section key={`${group.type}:${group.name}`}>
          <div className="flex items-center gap-2 bg-panel px-6 py-1.5 text-xs font-medium">
            <StatusIcon type={group.type} />
            {group.name}
            <span className="text-muted">{group.items.length}</span>
          </div>
          {group.items.map((issue) => (
            <Link
              key={issue.id}
              to={`/issue/${issue.identifier}`}
              className="flex items-center gap-3 border-b border-border/60 px-6 py-2 hover:bg-raised"
            >
              <PriorityIcon priority={issue.priority} />
              <span className="w-16 shrink-0 font-mono text-xs text-muted">{issue.identifier}</span>
              <StatusIcon type={issue.state.type} />
              <span className="min-w-0 flex-1 truncate">{issue.title}</span>
              {issue.labels.map((label) => (
                <span
                  key={label.id}
                  className="rounded-full border border-border px-2 py-0.5 text-xs text-muted"
                >
                  {label.name}
                </span>
              ))}
              {issue.dueDate && <span className="text-xs text-muted">{issue.dueDate}</span>}
            </Link>
          ))}
        </section>
      ))}
    </div>
  );
}
