import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { Kbd } from '@/components/ui/kbd';
import { FavoriteButton } from '../components/FavoriteButton';
import { StatusIcon } from '../components/Icons';
import { IssueRow } from '../components/IssueRow';
import { Loading } from '../components/Loading';
import { ViewSwitch } from '../components/ViewSwitch';
import { STATE_TYPE_ORDER } from '../lib/meta';
import { useTabs } from '../lib/tabs';
import { useTRPC, type IssueListItem } from '../lib/trpc';
import { useIssueShortcuts } from '../lib/useIssueShortcuts';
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
  const { data: teams } = useQuery(trpc.team.list.queryOptions());
  const update = useMutation(
    trpc.issue.update.mutationOptions({
      meta: { errorToast: "Couldn't update issue" },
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
  // Copy, favorite, delete, … act on the selected row (see `useIssueShortcuts`).
  useIssueShortcuts(issues?.find((i) => i.id === nav.selected));

  return (
    <div>
      <header className="sticky top-0 z-10 flex h-10 items-center gap-3 border-b border-border bg-background/90 px-4 backdrop-blur">
        <h1 className="text-sm font-medium">{teamKey ? `${teamKey} issues` : 'All issues'}</h1>
        {teamKey && <FavoriteButton kind="team" id={teams?.find((t) => t.key === teamKey)?.id} />}
        <ViewSwitch teamKey={teamKey} />
      </header>

      {error && (
        <p className="p-4 text-sm text-destructive">Couldn't load issues: {error.message}</p>
      )}
      {isPending && <Loading />}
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
          {group.items.map((issue, i) => (
            <IssueRow key={issue.id} issue={issue} nav={nav} onPatch={patch} first={i === 0} />
          ))}
        </section>
      ))}
    </div>
  );
}
