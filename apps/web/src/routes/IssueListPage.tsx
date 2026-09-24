import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Kbd } from '@/components/ui/kbd';
import { StatusIcon } from '../components/Icons';
import { PriorityPicker, StatusPicker } from '../components/IssuePickers';
import { ViewSwitch } from '../components/ViewSwitch';
import { formatMonthDay, formatTime } from '../lib/dates';
import { STATE_TYPE_ORDER } from '../lib/meta';
import { useTabs } from '../lib/tabs';
import { useTRPC, type IssueListItem } from '../lib/trpc';
import { useListNavigation } from '../lib/useListNavigation';

type Group = {
  name: string;
  type: IssueListItem['state']['type'];
  color: string;
  items: IssueListItem[];
};

/**
 * Keyed by the active tab's own restoration identity (falling back to `location.key`): `/` and
 * `/team/:teamKey` both render this, so without a key React would keep one instance across a
 * navigation between them, and `useListNavigation` (which reads its saved state on mount) would
 * carry the selection over and ignore the state saved for the entry returned to. Using the tab's
 * `locationKey` rather than the raw `location.key` also means switching browser-style tabs
 * (`lib/tabs.tsx`) restores that tab's own scroll/selection instead of starting fresh every time.
 */
export function IssueListPage() {
  const { key } = useLocation();
  const { tabs, activeId } = useTabs();
  const memoryKey = tabs.find((t) => t.id === activeId)?.locationKey ?? key;
  return <IssueList key={memoryKey} memoryKey={memoryKey} />;
}

function IssueList({ memoryKey }: { memoryKey: string }) {
  const trpc = useTRPC();
  const { teamKey } = useParams();
  const queryClient = useQueryClient();
  const { data: issues, isPending, error } = useQuery(trpc.issue.list.queryOptions({ teamKey }));
  const update = useMutation(
    trpc.issue.update.mutationOptions({
      onSuccess: () => queryClient.invalidateQueries(trpc.issue.pathFilter()),
    }),
  );
  const patch = (ref: string, changes: Parameters<typeof update.mutate>[0]['patch']) =>
    update.mutate({ ref, patch: changes });
  const navigate = useNavigate();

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

  // Row order as displayed (grouped), which is the order j/k walk through.
  const ids = useMemo(() => groups.flatMap((g) => g.items.map((i) => i.id)), [groups]);
  const openIssue = useCallback(
    (id: string) => {
      const issue = issues?.find((i) => i.id === id);
      if (issue) navigate(`/issue/${issue.identifier}`);
    },
    [issues, navigate],
  );
  const nav = useListNavigation({ ids, onOpen: openIssue, memoryKey });

  return (
    <div>
      <header className="sticky top-0 z-10 flex h-10 items-center gap-3 border-b border-border bg-background/90 px-4 backdrop-blur">
        <h1 className="text-sm font-medium">{teamKey ? `${teamKey} issues` : 'All issues'}</h1>
        <ViewSwitch teamKey={teamKey} />
      </header>

      {error && (
        <p className="p-4 text-sm text-destructive">Couldn't load issues: {error.message}</p>
      )}
      {update.error && (
        <div className="flex items-center gap-2 p-4 text-sm text-destructive">
          <p className="min-w-0 flex-1">Couldn't update issue: {update.error.message}</p>
          <Button variant="ghost" size="xs" onClick={() => update.reset()}>
            Dismiss
          </Button>
        </div>
      )}
      {isPending && <p className="p-4 text-sm text-muted-foreground">Loading…</p>}
      {issues?.length === 0 && (
        <p className="p-4 text-sm text-muted-foreground">
          No issues yet. Press <Kbd>C</Kbd> to create one.
        </p>
      )}

      {groups.map((group) => (
        <section key={`${group.type}:${group.name}`}>
          <div className="flex h-8 items-center gap-2 bg-panel px-4 text-sm font-medium">
            <StatusIcon type={group.type} />
            {group.name}
            <span className="text-muted-foreground">{group.items.length}</span>
          </div>
          {group.items.map((issue, i) => {
            const to = `/issue/${issue.identifier}`;
            // Not one big <Link>: the pickers are buttons, and those can't nest inside a link.
            return (
              <div
                key={issue.id}
                {...nav.rowProps(issue.id)}
                // The highlight is the keyboard/pointer selection, so there is no separate :hover.
                // scroll-mt clears the sticky page header (40px); a group's first row also clears
                // the group header (32px), so scrolling up to it doesn't hide the header.
                className={`flex h-9 ${i === 0 ? 'scroll-mt-[4.5rem]' : 'scroll-mt-11'} items-center gap-1 border-b border-border/60 pl-3 pr-4 data-[selected=true]:bg-accent data-[selected=true]:shadow-[inset_2px_0_0_var(--primary)]`}
              >
                <PriorityPicker
                  variant="icon"
                  value={issue.priority}
                  onChange={(priority) => patch(issue.id, { priority })}
                  shortcut="P"
                  {...nav.pickerProps(issue.id, 'priority')}
                />
                <Link
                  to={to}
                  className="flex h-full w-14 shrink-0 items-center pl-1 font-mono text-xs text-muted-foreground"
                >
                  {issue.identifier}
                </Link>
                <StatusPicker
                  variant="icon"
                  teamId={issue.teamId}
                  stateId={issue.stateId}
                  state={issue.state}
                  onChange={(stateId) => patch(issue.id, { stateId })}
                  shortcut="S"
                  {...nav.pickerProps(issue.id, 'status')}
                />
                <Link to={to} className="flex h-full min-w-0 flex-1 items-center gap-3 pl-1.5">
                  <span className="min-w-0 flex-1 truncate">{issue.title}</span>
                  {issue.labels.map((label) => (
                    <Badge key={label.id} variant="outline" className="text-muted-foreground">
                      {label.name}
                    </Badge>
                  ))}
                  {issue.dueDate && (
                    <span
                      className="w-12 shrink-0 text-right text-xs tabular-nums text-muted-foreground"
                      title={
                        issue.dueTime
                          ? `${issue.dueDate} ${formatTime(issue.dueTime)}`
                          : issue.dueDate
                      }
                    >
                      {formatMonthDay(issue.dueDate)}
                    </span>
                  )}
                </Link>
              </div>
            );
          })}
        </section>
      ))}
    </div>
  );
}
