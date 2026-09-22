import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type Announcements,
  type UniqueIdentifier,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { cn } from 'cn';
import { GripVertical, Plus, Trash2 } from 'lucide-react';
import { useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { MilestoneIcon, PriorityIcon, StatusIcon } from '../components/Icons';
import { CreateIssueDialog } from '../components/CreateIssueDialog';
import { Field } from '../components/Field';
import { InlineInput, InlineTextarea } from '../components/InlineField';
import { ProjectStatusPicker } from '../components/IssuePickers';
import { useTabTitle } from '../lib/tabs';
import {
  useTRPC,
  useTRPCClient,
  type IssueListItem,
  type MilestoneListItem,
  type ProjectDetail,
} from '../lib/trpc';
import { formatMonthDay } from '../lib/dates';

export function ProjectDetailPage() {
  const trpc = useTRPC();
  const { id = '' } = useParams();
  const { data: project, isPending, error } = useQuery(trpc.project.get.queryOptions({ id }));
  // Fired in parallel with project.get, not gated behind it — these only need the route's id,
  // which is already known, so nesting them inside ProjectView would waterfall the round trips.
  const { data: issues } = useQuery(
    trpc.issue.list.queryOptions({ projectId: id }, { enabled: !!id }),
  );
  const { data: milestones } = useQuery(
    trpc.milestone.list.queryOptions({ projectId: id }, { enabled: !!id }),
  );

  if (isPending) return <p className="p-6 text-sm text-muted-foreground">Loading…</p>;
  if (error) {
    return (
      <div className="p-6 text-sm">
        <p className="text-destructive">{error.message}</p>
        <Link to="/projects" className="text-primary hover:underline">
          Back to all projects
        </Link>
      </div>
    );
  }
  // Keyed by id so switching projects resets the uncontrolled title/description fields.
  return <ProjectView key={project.id} project={project} issues={issues} milestones={milestones} />;
}

/** Where "New issue" was clicked: the page header, or a milestone's group (`''` = no milestone). */
type Creating = { milestoneId: string } | null;

function ProjectView({
  project,
  issues,
  milestones,
}: {
  project: ProjectDetail;
  issues: IssueListItem[] | undefined;
  milestones: MilestoneListItem[] | undefined;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [creatingIssue, setCreatingIssue] = useState<Creating>(null);
  useTabTitle(project.name);

  // Issues embed a denormalized `project` and `milestone` (name/status/...), so a rename, status
  // change, or delete here must also invalidate cached issue queries or they'd show stale data.
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries(trpc.project.pathFilter()),
      queryClient.invalidateQueries(trpc.milestone.pathFilter()),
      queryClient.invalidateQueries(trpc.issue.pathFilter()),
    ]);
  const update = useMutation(trpc.project.update.mutationOptions({ onSuccess: refresh }));
  const remove = useMutation(
    trpc.project.delete.mutationOptions({
      onSuccess: async () => {
        await refresh();
        navigate('/projects');
      },
    }),
  );

  const patch = (p: Parameters<typeof update.mutate>[0]['patch']) =>
    update.mutate({ id: project.id, patch: p });

  // Linear's project view: one group per milestone, in milestone order, then the rest. With no
  // milestones there is a single, headerless group. An issue whose milestone isn't in the list
  // (still loading, or created elsewhere since it was fetched) goes in the last group rather than
  // disappearing.
  const groups = useMemo(() => {
    const known = new Set(milestones?.map((m) => m.id));
    const byMilestone = new Map<string, IssueListItem[]>();
    for (const issue of issues ?? []) {
      const key = issue.milestoneId && known.has(issue.milestoneId) ? issue.milestoneId : '';
      byMilestone.set(key, [...(byMilestone.get(key) ?? []), issue]);
    }
    return [
      ...(milestones ?? []).map((m) => ({ milestone: m, items: byMilestone.get(m.id) ?? [] })),
      { milestone: null, items: byMilestone.get('') ?? [] },
    ];
  }, [issues, milestones]);
  const grouped = !!milestones?.length;

  return (
    <div className="mx-auto grid max-w-5xl grid-cols-[1fr_15rem] gap-8 px-6 py-5">
      <div className="min-w-0">
        <div className="mb-2 flex h-6 items-center gap-2 text-xs text-muted-foreground">
          <Link to="/projects" className="hover:text-foreground">
            Projects
          </Link>
        </div>

        <InlineInput
          defaultValue={project.name}
          onBlur={(e) => {
            const name = e.target.value.trim();
            if (name && name !== project.name) patch({ name });
          }}
          className="text-xl font-semibold tracking-tight"
        />

        <InlineTextarea
          defaultValue={project.description ?? ''}
          onBlur={(e) =>
            e.target.value !== (project.description ?? '') &&
            patch({ description: e.target.value || null })
          }
          placeholder="Add a description (Markdown)…"
          rows={6}
          className="mt-3 rounded-md text-sm leading-relaxed focus:bg-panel"
        />

        <Milestones projectId={project.id} milestones={milestones} onChange={refresh} />

        <div className="mt-6 border-t border-border pt-3">
          <div className="mb-2 flex h-6 items-center justify-between">
            <h2 className="text-xs font-medium text-muted-foreground">Issues</h2>
            <Button
              size="xs"
              variant="outline"
              onClick={() => setCreatingIssue({ milestoneId: '' })}
            >
              New issue
            </Button>
          </div>

          {issues?.length === 0 && !grouped && (
            <p className="text-sm text-muted-foreground">No issues in this project yet.</p>
          )}
          {issues &&
            groups.map(({ milestone, items }) =>
              // Empty milestones still get a header (and its "+"); an empty "No milestone" doesn't.
              !grouped || milestone || items.length ? (
                <section key={milestone?.id ?? ''}>
                  {grouped && (
                    <div className="flex h-8 items-center gap-2 rounded-md bg-panel px-2 text-sm font-medium">
                      <MilestoneIcon progress={milestone?.progress} />
                      <span className="min-w-0 truncate">{milestone?.name ?? 'No milestone'}</span>
                      <span className="text-muted-foreground">{items.length}</span>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            size="icon-xs"
                            variant="ghost"
                            className="ml-auto"
                            aria-label={`New issue in ${milestone?.name ?? 'no milestone'}`}
                            onClick={() => setCreatingIssue({ milestoneId: milestone?.id ?? '' })}
                          >
                            <Plus />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>New issue</TooltipContent>
                      </Tooltip>
                    </div>
                  )}
                  {items.map((issue) => (
                    <IssueRow key={issue.id} issue={issue} />
                  ))}
                </section>
              ) : null,
            )}
        </div>
      </div>

      <aside className="flex flex-col gap-3 text-sm">
        <Field label="Status">
          <ProjectStatusPicker value={project.status} onChange={(status) => patch({ status })} />
        </Field>

        <Field label="Target date">
          <Input
            type="date"
            value={project.targetDate ?? ''}
            onChange={(e) => patch({ targetDate: e.target.value || null })}
          />
        </Field>

        <Button
          variant="destructive"
          onClick={() => confirm(`Delete ${project.name}?`) && remove.mutate({ id: project.id })}
          className="mt-4"
        >
          <Trash2 /> Delete project
        </Button>
      </aside>

      {creatingIssue && (
        <CreateIssueDialog
          defaultProjectId={project.id}
          defaultMilestoneId={creatingIssue.milestoneId || undefined}
          onClose={() => setCreatingIssue(null)}
        />
      )}
    </div>
  );
}

function IssueRow({ issue }: { issue: IssueListItem }) {
  return (
    <Link
      to={`/issue/${issue.identifier}`}
      className="flex h-9 items-center gap-2 border-b border-border/60 hover:bg-accent"
    >
      <PriorityIcon priority={issue.priority} />
      <StatusIcon type={issue.state.type} />
      <span className="w-14 shrink-0 font-mono text-xs text-muted-foreground">
        {issue.identifier}
      </span>
      <span className="min-w-0 flex-1 truncate">{issue.title}</span>
      {issue.dueDate && (
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground" title={issue.dueDate}>
          {formatMonthDay(issue.dueDate)}
        </span>
      )}
    </Link>
  );
}

/** The project's milestones: add, rename, re-date, delete, with each one's progress. */
function Milestones({
  projectId,
  milestones,
  onChange,
}: {
  projectId: string;
  milestones: MilestoneListItem[] | undefined;
  onChange: () => Promise<unknown>;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');

  const create = useMutation(
    trpc.milestone.create.mutationOptions({
      onSuccess: async () => {
        setName('');
        await onChange();
      },
    }),
  );
  const update = useMutation(trpc.milestone.update.mutationOptions({ onSuccess: onChange }));
  const remove = useMutation(trpc.milestone.delete.mutationOptions({ onSuccess: onChange }));

  // Drop = the new order right away (the issue groups read the same query, so they move too),
  // rolled back if the server refuses, e.g. because a milestone was added elsewhere meanwhile.
  // Quick successive drops are sent one after another (the `queue` chain), so the server applies
  // them in order, and only the last one to settle rolls back or refetches: an earlier one doing
  // it would show an intermediate order, or undo the later drop, while that drop is still queued.
  // Not TanStack's `scope`: a mutation it queues only resumes while the window has focus, so a
  // second drop followed by switching away would sit unsent.
  const trpcClient = useTRPCClient();
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  // The list as it was before the current burst of drops: what a failed burst rolls back to (a
  // later drop's own snapshot would be an earlier drop's order, which may have been refused too).
  const beforeBurst = useRef<MilestoneListItem[] | undefined>(undefined);
  const listKey = trpc.milestone.list.queryKey({ projectId });
  const reorderKey = trpc.milestone.reorder.mutationKey();
  const isLastReorder = () => queryClient.isMutating({ mutationKey: reorderKey }) <= 1;
  const reorderMutation = useMutation({
    ...trpc.milestone.reorder.mutationOptions({
      onMutate: async ({ ids }) => {
        await queryClient.cancelQueries({ queryKey: listKey });
        const previous = queryClient.getQueryData(listKey);
        if (isLastReorder()) beforeBurst.current = previous;
        const byId = new Map(previous?.map((m) => [m.id, m]));
        queryClient.setQueryData(
          listKey,
          ids.map((id) => byId.get(id)!),
        );
      },
      onError: () => {
        if (beforeBurst.current && isLastReorder()) {
          queryClient.setQueryData(listKey, beforeBurst.current);
        }
      },
      onSettled: () =>
        isLastReorder() ? queryClient.invalidateQueries({ queryKey: listKey }) : undefined,
    }),
    mutationFn: (input: { projectId: string; ids: string[] }) => {
      const request = queue.current
        .catch(() => {})
        .then(() => trpcClient.milestone.reorder.mutate(input));
      queue.current = request;
      return request;
    },
  });
  const reorder = (ids: string[]) => reorderMutation.mutate({ projectId, ids });

  // A grip handle, not the whole row, starts a drag, so the name and date fields stay usable.
  // Mouse needs a few pixels of movement (a click on the handle is not a drag); keyboard: Space
  // lifts, arrows move, Space drops, Esc cancels.
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  // dnd-kit's default announcements read out ids; use names.
  const nameOf = (id: UniqueIdentifier) => milestones?.find((m) => m.id === id)?.name ?? '';
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up milestone ${nameOf(active.id)}.`,
    onDragOver: ({ active, over }) =>
      over ? `Milestone ${nameOf(active.id)} is over ${nameOf(over.id)}.` : undefined,
    onDragEnd: ({ active, over }) =>
      over
        ? `Milestone ${nameOf(active.id)} was dropped at ${nameOf(over.id)}'s position.`
        : `Milestone ${nameOf(active.id)} was dropped.`,
    onDragCancel: ({ active }) => `Moving milestone ${nameOf(active.id)} was canceled.`,
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim() && !create.isPending) create.mutate({ projectId, name });
  };

  return (
    <div className="mt-6 border-t border-border pt-3">
      <div className="mb-2 flex h-6 items-center justify-between">
        <h2 className="text-xs font-medium text-muted-foreground">Milestones</h2>
        {!adding && (
          <Button size="xs" variant="outline" onClick={() => setAdding(true)}>
            Add milestone
          </Button>
        )}
      </div>

      {milestones?.length === 0 && !adding && (
        <p className="text-sm text-muted-foreground">
          Break the project into milestones to track its phases.
        </p>
      )}

      {milestones && milestones.length > 0 && (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          accessibility={{ announcements }}
          // A new attempt clears the previous failure's message.
          onDragStart={() => reorderMutation.reset()}
          onDragEnd={({ active, over }) => {
            if (!over || active.id === over.id) return;
            const ids = milestones.map((m) => m.id);
            reorder(arrayMove(ids, ids.indexOf(String(active.id)), ids.indexOf(String(over.id))));
          }}
        >
          <SortableContext items={milestones} strategy={verticalListSortingStrategy}>
            {milestones.map((m) => (
              <MilestoneRow
                key={m.id}
                milestone={m}
                onRename={(name) => update.mutate({ id: m.id, patch: { name } })}
                onTargetDate={(targetDate) => update.mutate({ id: m.id, patch: { targetDate } })}
                onDelete={() => remove.mutate({ id: m.id })}
              />
            ))}
          </SortableContext>
        </DndContext>
      )}

      {adding && (
        <form onSubmit={submit} className="mt-2 flex items-center gap-2">
          <MilestoneIcon />
          <Input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Escape') return;
              setAdding(false);
              setName('');
            }}
            placeholder="Milestone name"
            className="flex-1"
          />
          <Button type="submit" size="sm" disabled={!name.trim() || create.isPending}>
            Add
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              setAdding(false);
              setName('');
            }}
          >
            Done
          </Button>
        </form>
      )}
      {create.error && <p className="mt-2 text-sm text-destructive">{create.error.message}</p>}
      {reorderMutation.error && (
        // The list has already been rolled back and refetched; say why the drop didn't stick.
        <p className="mt-2 text-sm text-destructive">
          Couldn't reorder: {reorderMutation.error.message}. The list has been refreshed; try again.
        </p>
      )}
    </div>
  );
}

function MilestoneRow({
  milestone: m,
  onRename,
  onTargetDate,
  onDelete,
}: {
  milestone: MilestoneListItem;
  onRename: (name: string) => void;
  onTargetDate: (targetDate: string | null) => void;
  onDelete: () => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: m.id });
  const { total, completed } = m.progress;
  const percent = total ? Math.round((completed / total) * 100) : 0;

  return (
    <div
      ref={setNodeRef}
      // Vertical only: a list has nowhere to go sideways.
      style={{ transform: CSS.Translate.toString(transform && { ...transform, x: 0 }), transition }}
      className={cn(
        'group relative flex h-9 items-center gap-2 border-b border-border/60 bg-background',
        isDragging && 'z-10 shadow-sm',
      )}
    >
      <Button
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        type="button"
        size="icon-xs"
        variant="ghost"
        aria-label={`Reorder ${m.name}`}
        // In the page gutter (24px), left of the row, so the row's own layout is unchanged.
        className="absolute top-1/2 -left-6 -translate-y-1/2 cursor-grab touch-none text-muted-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100 active:cursor-grabbing"
      >
        <GripVertical />
      </Button>
      <MilestoneIcon progress={m.progress} />
      <InlineInput
        // Keyed by name, so a rename from elsewhere resets the uncontrolled field.
        key={m.name}
        defaultValue={m.name}
        aria-label="Milestone name"
        onBlur={(e) => {
          const next = e.target.value.trim();
          if (next && next !== m.name) onRename(next);
          else e.target.value = m.name;
        }}
        className="h-7 min-w-0 flex-1 text-sm"
      />
      <span
        className="shrink-0 text-xs tabular-nums text-muted-foreground"
        title={`${completed} of ${total} issues completed`}
      >
        {percent}% · {completed}/{total}
      </span>
      <Input
        type="date"
        aria-label="Target date"
        value={m.targetDate ?? ''}
        onChange={(e) => onTargetDate(e.target.value || null)}
        className="h-6 w-32 shrink-0 px-1.5 text-xs"
      />
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={`Delete ${m.name}`}
            className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
            onClick={() =>
              confirm(`Delete milestone ${m.name}? Its issues stay in the project.`) && onDelete()
            }
          >
            <Trash2 />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Delete milestone</TooltipContent>
      </Tooltip>
    </div>
  );
}
