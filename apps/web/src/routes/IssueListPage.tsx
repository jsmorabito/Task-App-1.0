import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Kbd } from '@/components/ui/kbd';
import { CreateIssueDialog } from '../components/CreateIssueDialog';
import { EmptyState } from '../components/EmptyState';
import { FavoriteButton } from '../components/FavoriteButton';
import { GetStarted, Welcome } from '../components/GetStarted';
import { groupByStatus, IssueGroups } from '../components/IssueGroups';
import { Loading } from '../components/Loading';
import { ViewSwitch } from '../components/ViewSwitch';
import { getStarted, useGetStarted } from '../lib/getStarted';
import { useTabs } from '../lib/tabs';
import { useTRPC } from '../lib/trpc';
import { useIssueShortcuts } from '../lib/useIssueShortcuts';
import { useListNavigation } from '../lib/useListNavigation';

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
  const firstSteps = useGetStarted();
  const [creating, setCreating] = useState(false);

  const groups = useMemo(() => groupByStatus(issues ?? []), [issues]);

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
      {issues?.length === 0 &&
        (teamKey ? (
          <EmptyState
            icon={Copy}
            title="No issues yet"
            actions={
              <Button onClick={() => setCreating(true)}>
                New issue <Kbd>C</Kbd>
              </Button>
            }
          >
            An issue is one piece of work: a task, a bug, an idea. Give it a status and someone to
            do it, and everyone sees where it stands.
          </EmptyState>
        ) : (
          <Welcome />
        ))}
      {!teamKey && firstSteps && !!issues?.length && (
        <div className="border-b border-border px-4 py-3">
          <GetStarted onDismiss={getStarted.dismiss} />
        </div>
      )}

      <IssueGroups groups={groups} nav={nav} onPatch={patch} />
      {creating && (
        <CreateIssueDialog defaultTeamKey={teamKey} onClose={() => setCreating(false)} />
      )}
    </div>
  );
}
