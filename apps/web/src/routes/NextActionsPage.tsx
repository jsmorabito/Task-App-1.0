import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Plus, StepForward } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { AssigneePicker, PriorityPicker, StatusPicker } from '../components/IssuePickers';
import { DueLabel } from '../components/DueLabel';
import { EmptyState } from '../components/EmptyState';
import { Loading } from '../components/Loading';
import { ProjectGoal } from '../components/ProjectGoal';
import { ProjectsSwitch } from '../components/ViewSwitch';
import { formatMonthDay, todayISO } from '../lib/dates';
import { useTabTitle } from '../lib/tabs';
import { toast } from '../lib/toast';
import { useTRPC, type NextActionRow } from '../lib/trpc';
import { useListNavigation } from '../lib/useListNavigation';
import { useIsPhone } from '../lib/useViewport';

/**
 * Next actions (`/projects/next`): every started project with its goal and the one issue to do
 * next, derived by the server (`listNextActions`). Completing it promotes the following one on the
 * refetch. Keyed by `location.key` so `useListNavigation`'s saved selection belongs to this entry.
 */
export function NextActionsPage() {
  const { key } = useLocation();
  return <NextActions key={key} />;
}

function NextActions() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const phone = useIsPhone();
  useTabTitle('Next actions');
  const listOptions = trpc.project.nextActions.queryOptions();
  const { data: rows, isPending, error } = useQuery(listOptions);
  const [adding, setAdding] = useState<string | null>(null);

  // A changed issue can change any row (and the issue list/detail caches), so refresh both.
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries(trpc.project.pathFilter()),
      queryClient.invalidateQueries(trpc.issue.pathFilter()),
    ]);
  const updateIssue = useMutation(
    trpc.issue.update.mutationOptions({
      meta: { errorToast: "Couldn't update issue" },
      onSettled: refresh,
    }),
  );
  const updateProject = useMutation(
    trpc.project.update.mutationOptions({
      meta: { errorToast: "Couldn't save the goal" },
      onSettled: () => queryClient.invalidateQueries(trpc.project.pathFilter()),
    }),
  );

  const setRow = (projectId: string, change: (row: NextActionRow) => NextActionRow) =>
    queryClient.setQueryData(listOptions.queryKey, (old) =>
      old?.map((row) => (row.id === projectId ? change(row) : row)),
    );

  const complete = (row: NextActionRow) => {
    const issue = row.nextAction;
    if (!issue?.doneStateId) return;
    const previous = issue.state.id;
    // Shown struck through until the refetch brings the promoted issue.
    setRow(row.id, (r) => ({
      ...r,
      nextAction: r.nextAction && {
        ...r.nextAction,
        state: { id: issue.doneStateId!, name: 'Done', type: 'completed' },
      },
    }));
    // Undo waits for this to land, or it could reach the server first and be overwritten.
    const completed = updateIssue
      .mutateAsync({ ref: issue.id, patch: { stateId: issue.doneStateId } })
      .catch(() => {}); // toasted by the MutationCache
    toast(`${issue.identifier} done`, {
      id: 'next-action-done',
      action: {
        label: 'Undo',
        onClick: () =>
          void completed.then(() =>
            updateIssue.mutate({ ref: issue.id, patch: { stateId: previous } }),
          ),
      },
    });
  };

  const ids = useMemo(() => rows?.map((r) => r.id) ?? [], [rows]);
  const open = useCallback(
    (id: string) => {
      const row = rows?.find((r) => r.id === id);
      if (!row) return;
      navigate(row.nextAction ? `/issue/${row.nextAction.identifier}` : `/project/${row.id}`);
    },
    [rows, navigate],
  );
  const nav = useListNavigation({ ids, onOpen: open });

  return (
    <div>
      <header className="sticky top-0 z-10 flex h-10 items-center gap-3 border-b border-border bg-background/90 px-4 backdrop-blur">
        <h1 className="text-title font-semibold">Projects</h1>
        <ProjectsSwitch />
      </header>

      {error && (
        <p className="p-4 text-sm text-destructive">Couldn't load next actions: {error.message}</p>
      )}
      {isPending && <Loading />}
      {rows?.length === 0 && (
        <EmptyState
          icon={StepForward}
          title="No started projects"
          actions={
            <Button variant="outline" asChild>
              <Link to="/projects">Go to projects</Link>
            </Button>
          }
        >
          The one thing to do next in each project that is under way. Set a project's status to
          Started to see it here.
        </EmptyState>
      )}

      {rows?.map((row) => (
        <section
          key={row.id}
          {...nav.rowProps(row.id)}
          className={`group ${phone ? 'scroll-mt-12' : 'scroll-mt-11'}`}
        >
          <div
            className={`flex ${phone ? 'h-11' : 'h-8'} items-center gap-3 bg-panel pl-4 pr-2 text-sm`}
          >
            <Link
              to={`/project/${row.id}`}
              className="max-w-[45%] shrink-0 truncate font-medium hover:underline"
            >
              {row.name}
            </Link>
            <ProjectGoal
              goal={row.goal}
              onSave={(goal) => updateProject.mutate({ id: row.id, patch: { goal } })}
              className="min-w-0 flex-1 text-muted-foreground focus:text-foreground"
            />
            {row.eligible > 1 && (
              <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                +{row.eligible - 1} queued
              </span>
            )}
            <IconAction
              label="Add issue"
              onClick={() => setAdding(adding === row.id ? null : row.id)}
              phone={phone}
            >
              <Plus />
            </IconAction>
          </div>

          <NextActionLine
            row={row}
            phone={phone}
            nav={nav}
            onPatch={(patch) => updateIssue.mutate({ ref: row.nextAction!.id, patch })}
            onComplete={() => complete(row)}
          />

          {adding === row.id && (
            <QuickAdd
              projectId={row.id}
              phone={phone}
              onDone={() => setAdding(null)}
              onAdded={refresh}
            />
          )}
        </section>
      ))}
    </div>
  );
}

function NextActionLine({
  row,
  phone,
  nav,
  onPatch,
  onComplete,
}: {
  row: NextActionRow;
  phone: boolean;
  nav: ReturnType<typeof useListNavigation>;
  onPatch: (patch: { stateId?: string; priority?: number; assignee?: string | null }) => void;
  onComplete: () => void;
}) {
  const rowCls = `flex ${phone ? 'h-11' : 'h-9'} items-center gap-1 border-b border-border/60 pl-3 pr-2 group-data-[selected=true]:bg-accent group-data-[selected=true]:shadow-[inset_2px_0_0_var(--primary)]`;
  const issue = row.nextAction;

  if (!issue) {
    return (
      <div className={rowCls}>
        <Badge variant="outline" className="ml-1 text-muted-foreground">
          No next action
        </Badge>
        {row.backlog > 0 && (
          <span className="text-xs text-muted-foreground">· {row.backlog} in backlog</span>
        )}
        {row.parked > 0 && (
          <span
            className="text-xs text-muted-foreground"
            title="Unstarted issues whose target date hasn't begun yet"
          >
            · {row.parked} scheduled for later
          </span>
        )}
      </div>
    );
  }

  const done = issue.state.type === 'completed';
  const to = `/issue/${issue.identifier}`;
  return (
    <div className={rowCls}>
      <PriorityPicker
        variant="icon"
        value={issue.priority}
        onChange={(priority) => onPatch({ priority })}
        shortcut="P"
        {...nav.pickerProps(row.id, 'priority')}
      />
      <Link
        to={to}
        className="flex h-full min-w-14 shrink-0 items-center pl-1 whitespace-nowrap font-mono text-xs text-muted-foreground"
      >
        {issue.identifier}
      </Link>
      <StatusPicker
        variant="icon"
        teamId={issue.teamId}
        stateId={issue.state.id}
        state={issue.state}
        onChange={(stateId) => onPatch({ stateId })}
        shortcut="S"
        {...nav.pickerProps(row.id, 'status')}
      />
      <Link to={to} className="flex h-full min-w-0 flex-1 items-center gap-3 pl-1.5">
        <span
          className={`min-w-0 flex-1 truncate ${done ? 'text-muted-foreground line-through' : ''}`}
        >
          {issue.title}
        </span>
        {issue.milestone && !phone && (
          <span className="max-w-40 shrink-0 truncate text-xs text-muted-foreground">
            {issue.milestone}
          </span>
        )}
        {issue.dueDate && (
          <DueLabel
            overdue={!done && issue.dueDate < todayISO()}
            className="min-w-16"
            title={issue.dueDate}
          >
            {formatMonthDay(issue.dueDate)}
          </DueLabel>
        )}
      </Link>
      {!phone && (
        <AssigneePicker
          variant="icon"
          assignee={issue.assignee}
          onChange={(assignee) => onPatch({ assignee })}
          shortcut="A"
          {...nav.pickerProps(row.id, 'assignee')}
        />
      )}
      <IconAction
        label="Mark done"
        onClick={onComplete}
        disabled={done || !issue.doneStateId}
        phone={phone}
      >
        <Check />
      </IconAction>
    </div>
  );
}

function IconAction({
  label,
  onClick,
  disabled,
  phone,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  phone: boolean;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size={phone ? 'icon' : 'icon-sm'}
          aria-label={label}
          onClick={onClick}
          disabled={disabled}
          className="shrink-0 text-muted-foreground"
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** "+" on a row: a new issue in the project, in a status that makes it eligible (server-side). */
function QuickAdd({
  projectId,
  phone,
  onDone,
  onAdded,
}: {
  projectId: string;
  phone: boolean;
  onDone: () => void;
  onAdded: () => Promise<unknown>;
}) {
  const trpc = useTRPC();
  const [title, setTitle] = useState('');
  const add = useMutation(
    trpc.project.quickAdd.mutationOptions({
      meta: { errorToast: false },
      onSuccess: async () => {
        setTitle('');
        await onAdded();
      },
    }),
  );
  return (
    <form
      className={`flex ${phone ? 'min-h-11' : 'min-h-9'} flex-wrap items-center gap-2 border-b border-border/60 py-1 pl-4 pr-2`}
      onSubmit={(e) => {
        e.preventDefault();
        if (title.trim()) add.mutate({ projectId, title });
      }}
    >
      <Input
        autoFocus
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && onDone()}
        placeholder="New issue title…"
        aria-label="New issue title"
        enterKeyHint="send"
        className="min-w-0 flex-1"
      />
      <Button type="submit" size="sm" disabled={!title.trim() || add.isPending}>
        Add
      </Button>
      <Button type="button" variant="ghost" size="sm" onClick={onDone}>
        Cancel
      </Button>
      {add.error && (
        <p className="w-full text-xs text-destructive">Couldn't add: {add.error.message}</p>
      )}
    </form>
  );
}
