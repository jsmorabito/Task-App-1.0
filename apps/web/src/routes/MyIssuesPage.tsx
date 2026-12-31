import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CircleUser, History, SquarePen, type LucideIcon } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { EmptyState } from '../components/EmptyState';
import { groupByStatus, IssueGroups } from '../components/IssueGroups';
import { IssueRow } from '../components/IssueRow';
import { Loading } from '../components/Loading';
import { MyIssuesSwitch } from '../components/ViewSwitch';
import { useTabs } from '../lib/tabs';
import { useTRPC, type RouterInputs } from '../lib/trpc';
import { useIssueShortcuts } from '../lib/useIssueShortcuts';
import { useListNavigation } from '../lib/useListNavigation';

type View = RouterInputs['issue']['mine']['view'];

const EMPTY: Record<View, { icon: LucideIcon; title: string; text: string }> = {
  assigned: {
    icon: CircleUser,
    title: 'Nothing assigned to you',
    text: 'Issues someone gives you, or that you take on yourself, are listed here.',
  },
  created: {
    icon: SquarePen,
    title: "You haven't created any issues",
    text: 'Issues you create stay easy to find here, whoever ends up doing them.',
  },
  subscribed: {
    icon: Bell,
    title: "You aren't following any issues",
    text: 'You follow the issues you create, are assigned or comment on, and any other you subscribe to. Their news goes to your inbox.',
  },
  activity: {
    icon: History,
    title: 'No activity yet',
    text: 'The issues you changed or commented on, the latest first.',
  },
};

const isView = (view: string): view is View => Object.hasOwn(EMPTY, view);
const isDone = (issue: { state: { type: string } }) =>
  issue.state.type === 'completed' || issue.state.type === 'canceled';

/** The lists showing finished issues, by `memoryKey`: going Back to one must find the row it left. */
const showingDone = new Set<string>();

/** Linear's "My issues": the person's own, in four tabs. Keyed like `IssueListPage`, for its reasons. */
export function MyIssuesPage() {
  const { key } = useLocation();
  const { view = 'assigned' } = useParams();
  const { tabs, activeId } = useTabs();
  const memoryKey = tabs.find((t) => t.id === activeId)?.locationKey ?? key;
  if (!isView(view)) return <Navigate to="/my-issues" replace />;
  return <MyIssues key={`${memoryKey}:${view}`} view={view} memoryKey={memoryKey} />;
}

function MyIssues({ view, memoryKey }: { view: View; memoryKey: string }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { data: issues, isPending, error } = useQuery(trpc.issue.mine.queryOptions({ view }));
  const update = useMutation(
    trpc.issue.update.mutationOptions({
      meta: { errorToast: "Couldn't update issue" },
      onSuccess: () => queryClient.invalidateQueries(trpc.issue.pathFilter()),
    }),
  );
  const patch = (ref: string, changes: Parameters<typeof update.mutate>[0]['patch']) =>
    update.mutate({ ref, patch: changes });

  // Finished work would bury what is left to do; Activity is about the past, so it shows all.
  const [showDone, setShowDone] = useState(() => showingDone.has(memoryKey));
  const toggleDone = () => {
    if (showDone) showingDone.delete(memoryKey);
    else showingDone.add(memoryKey);
    setShowDone(!showDone);
  };
  const done = view === 'activity' ? 0 : (issues?.filter(isDone).length ?? 0);
  const shown = useMemo(
    () =>
      view === 'activity' || showDone ? (issues ?? []) : (issues ?? []).filter((i) => !isDone(i)),
    [issues, showDone, view],
  );
  const groups = useMemo(() => (view === 'activity' ? null : groupByStatus(shown)), [shown, view]);
  const ids = useMemo(
    () => (groups ? groups.flatMap((g) => g.items) : shown).map((i) => i.id),
    [groups, shown],
  );
  const open = useCallback(
    (id: string) => {
      const issue = issues?.find((i) => i.id === id);
      if (issue) navigate(`/issue/${issue.identifier}`);
    },
    [issues, navigate],
  );
  const nav = useListNavigation({ ids, onOpen: open, memoryKey });
  // Copy, favorite, delete, … act on the selected row (see `useIssueShortcuts`).
  useIssueShortcuts(issues?.find((i) => i.id === nav.selected));

  return (
    <div>
      <header className="sticky top-0 z-10 flex h-10 items-center gap-3 overflow-x-auto border-b border-border bg-background/90 px-4 backdrop-blur [scrollbar-width:none]">
        <h1 className="shrink-0 text-sm font-medium">My issues</h1>
        <MyIssuesSwitch />
      </header>

      {error && (
        <p className="p-4 text-sm text-destructive">Couldn't load issues: {error.message}</p>
      )}
      {isPending && <Loading />}
      {issues?.length === 0 && (
        <EmptyState icon={EMPTY[view].icon} title={EMPTY[view].title}>
          {EMPTY[view].text}
        </EmptyState>
      )}
      {!!issues?.length && !shown.length && (
        <EmptyState icon={EMPTY[view].icon} title="All done">
          Nothing open here.
        </EmptyState>
      )}

      {groups ? (
        <IssueGroups groups={groups} nav={nav} onPatch={patch} />
      ) : (
        shown.map((issue) => <IssueRow key={issue.id} issue={issue} nav={nav} onPatch={patch} />)
      )}

      {done > 0 && (
        <div className="flex items-center justify-center gap-2 p-3 text-sm text-muted-foreground">
          {!showDone && <span>{done} finished</span>}
          <Button variant="ghost" size="sm" onClick={toggleDone}>
            {showDone ? 'Hide finished' : 'Show'}
          </Button>
        </div>
      )}
    </div>
  );
}
