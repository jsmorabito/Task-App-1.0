import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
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
import { useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { StateType } from '../lib/meta';
import { useTRPC, useTRPCClient, type RouterOutputs } from '../lib/trpc';
import { StatusIcon } from './Icons';
import { InlineInput } from './InlineField';
import { PickerField } from './Picker';

type State = RouterOutputs['state']['list'][number];

/** Workflow order, as the server keeps `position` (not the lists' started-first order). */
const GROUPS: { type: StateType; label: string }[] = [
  { type: 'backlog', label: 'Backlog' },
  { type: 'unstarted', label: 'Unstarted' },
  { type: 'started', label: 'Started' },
  { type: 'completed', label: 'Completed' },
  { type: 'canceled', label: 'Canceled' },
];

/**
 * Team settings' "Issue statuses", after Linear's: the team's statuses grouped by type, each
 * renamed in place, dragged to reorder within its group, or deleted (its issues move to a status
 * picked in the dialog). "+" adds one to a group. A type's last status can't be deleted.
 */
export function TeamStatuses({ teamId, phone }: { teamId: string; phone: boolean }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const listKey = trpc.state.list.queryKey({ teamId });
  const { data: states } = useQuery(trpc.state.list.queryOptions({ teamId }));
  const { data: counts } = useQuery(trpc.state.issueCounts.queryOptions({ teamId }));
  const [adding, setAdding] = useState<StateType | null>(null);
  const [deleting, setDeleting] = useState<State | null>(null);

  const refreshStates = () => queryClient.invalidateQueries(trpc.state.pathFilter());
  // A rename or delete changes the status shown on issues everywhere (lists, boards, inbox).
  const refreshAll = () => queryClient.invalidateQueries();

  const create = useMutation(
    trpc.state.create.mutationOptions({
      meta: { errorToast: "Couldn't add the status" },
      onSuccess: () => setAdding(null),
      onSettled: refreshStates,
    }),
  );
  const rename = useMutation(
    trpc.state.update.mutationOptions({
      meta: { errorToast: "Couldn't rename the status" },
      onSettled: refreshAll,
    }),
  );
  const remove = useMutation(
    trpc.state.delete.mutationOptions({
      meta: { errorToast: "Couldn't delete the status" },
      onSuccess: () => setDeleting(null),
      onSettled: refreshAll,
    }),
  );
  // A drop shows the new order right away. Like the project page's milestones: quick successive
  // drops are sent one after another (the `queue` chain), so the server applies them in order, and
  // only the last one to settle rolls back (to the order before the burst) or refetches.
  const trpcClient = useTRPCClient();
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const beforeBurst = useRef<State[] | undefined>(undefined);
  const reorderKey = trpc.state.reorder.mutationKey();
  const isLastReorder = () => queryClient.isMutating({ mutationKey: reorderKey }) <= 1;
  const reorder = useMutation({
    ...trpc.state.reorder.mutationOptions({
      meta: { errorToast: "Couldn't reorder the statuses" },
      onMutate: async ({ ids }) => {
        await queryClient.cancelQueries({ queryKey: listKey });
        const previous = queryClient.getQueryData(listKey);
        if (isLastReorder()) beforeBurst.current = previous;
        const byId = new Map(previous?.map((s) => [s.id, s]));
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
      onSettled: () => (isLastReorder() ? refreshStates() : undefined),
    }),
    mutationFn: (input: { teamId: string; ids: string[] }) => {
      const request = queue.current
        .catch(() => {})
        .then(() => trpcClient.state.reorder.mutate(input));
      queue.current = request;
      return request;
    },
  });

  // A grip handle starts a drag (the name stays editable); see the project page's milestones.
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  if (!states) return null;

  return (
    <div className="flex flex-col gap-4">
      {GROUPS.map(({ type, label }) => {
        const group = states.filter((s) => s.type === type);
        return (
          <div key={type}>
            <div className="mb-1 flex h-8 items-center justify-between pr-1 pl-4">
              <span className="text-xs font-medium text-muted-foreground">{label}</span>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Add ${label.toLowerCase()} status`}
                    onClick={() => setAdding(type)}
                    className="text-muted-foreground"
                  >
                    <Plus />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Add status</TooltipContent>
              </Tooltip>
            </div>
            <div className="divide-y divide-border rounded-lg border border-border bg-panel">
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragEnd={({ active, over }) => {
                  if (!over || active.id === over.id) return;
                  const ids = group.map((s) => s.id);
                  const moved = arrayMove(
                    ids,
                    ids.indexOf(String(active.id)),
                    ids.indexOf(String(over.id)),
                  );
                  // The whole team's list, this group's slice replaced by its new order.
                  let i = 0;
                  const all = states.map((s) => (s.type === type ? moved[i++]! : s.id));
                  reorder.mutate({ teamId, ids: all });
                }}
              >
                <SortableContext items={group} strategy={verticalListSortingStrategy}>
                  {group.map((state) => (
                    <StatusRow
                      key={state.id}
                      state={state}
                      phone={phone}
                      count={counts?.[state.id] ?? 0}
                      last={group.length === 1}
                      onRename={(name) => rename.mutate({ id: state.id, name })}
                      onDelete={() => setDeleting(state)}
                    />
                  ))}
                </SortableContext>
              </DndContext>
              {adding === type && (
                <NewStatusRow
                  type={type}
                  pending={create.isPending}
                  onCancel={() => setAdding(null)}
                  onSubmit={(name) => create.mutate({ teamId, name, type })}
                />
              )}
            </div>
          </div>
        );
      })}
      {deleting && (
        <DeleteStatusDialog
          state={deleting}
          states={states}
          count={counts?.[deleting.id] ?? 0}
          pending={remove.isPending}
          onClose={() => setDeleting(null)}
          onConfirm={(replacementId) => remove.mutate({ id: deleting.id, replacementId })}
        />
      )}
    </div>
  );
}

function StatusRow({
  state,
  phone,
  count,
  last,
  onRename,
  onDelete,
}: {
  state: State;
  phone: boolean;
  count: number;
  last: boolean;
  onRename: (name: string) => void;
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
  } = useSortable({ id: state.id });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform && { ...transform, x: 0 }), transition }}
      className={cn(
        'group relative flex items-center gap-2 bg-panel pr-2 pl-1 first:rounded-t-lg last:rounded-b-lg',
        phone ? 'h-11' : 'h-9',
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
        aria-label={`Reorder ${state.name}`}
        className={cn(
          'shrink-0 cursor-grab touch-none text-muted-foreground active:cursor-grabbing',
          !phone &&
            'opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100',
        )}
      >
        <GripVertical />
      </Button>
      <StatusIcon type={state.type} />
      <InlineInput
        // Keyed by name, so a rename from elsewhere (or a refused one) resets the field.
        key={state.name}
        defaultValue={state.name}
        aria-label="Status name"
        maxLength={50}
        onBlur={(e) => {
          const next = e.target.value.trim();
          if (next && next !== state.name) onRename(next);
          else e.target.value = state.name;
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') {
            e.currentTarget.value = state.name;
            e.currentTarget.blur();
          }
        }}
        enterKeyHint={phone ? 'done' : undefined}
        className={cn('min-w-0 flex-1', phone ? 'h-9 text-base desk:text-base' : 'h-7 text-sm')}
      />
      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
        {count === 1 ? '1 issue' : `${count} issues`}
      </span>
      <Tooltip>
        <TooltipTrigger asChild>
          {/* A span, so the tooltip still shows on the disabled button. */}
          <span tabIndex={last ? 0 : -1}>
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={`Delete ${state.name}`}
              disabled={last}
              onClick={onDelete}
              className={cn(
                'text-muted-foreground',
                !phone &&
                  'opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100',
              )}
            >
              <Trash2 />
            </Button>
          </span>
        </TooltipTrigger>
        <TooltipContent>
          {last ? 'A team needs at least one status of each type' : 'Delete status'}
        </TooltipContent>
      </Tooltip>
    </div>
  );
}

function NewStatusRow({
  type,
  pending,
  onCancel,
  onSubmit,
}: {
  type: StateType;
  pending: boolean;
  onCancel: () => void;
  onSubmit: (name: string) => void;
}) {
  const [name, setName] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim() && !pending) onSubmit(name.trim());
  };
  return (
    <form onSubmit={submit} className="flex h-11 items-center gap-2 px-3">
      <StatusIcon type={type} />
      <Input
        autoFocus
        value={name}
        maxLength={50}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && onCancel()}
        placeholder="Status name"
        className="h-7 min-w-0 flex-1"
      />
      <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
        Cancel
      </Button>
      <Button type="submit" size="sm" disabled={!name.trim() || pending}>
        Add
      </Button>
    </form>
  );
}

/** Asks where the status's issues go: another status of the team, one of the same type first. */
function DeleteStatusDialog({
  state,
  states,
  count,
  pending,
  onClose,
  onConfirm,
}: {
  state: State;
  states: State[];
  count: number;
  pending: boolean;
  onClose: () => void;
  onConfirm: (replacementId: string) => void;
}) {
  const others = states.filter((s) => s.id !== state.id);
  const [replacementId, setReplacementId] = useState(
    () => (others.find((s) => s.type === state.type) ?? others[0])?.id ?? '',
  );
  const options = others.map((s) => ({
    value: s.id,
    label: s.name,
    icon: <StatusIcon type={s.type} />,
  }));
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent showCloseButton={false} className="gap-3 sm:max-w-md">
        <DialogTitle className="text-sm leading-normal font-semibold">
          Delete status “{state.name}”?
        </DialogTitle>
        <DialogDescription className="leading-relaxed">
          {count === 0
            ? 'No issues use this status.'
            : `${count === 1 ? '1 issue uses' : `${count} issues use`} this status. Move ${
                count === 1 ? 'it' : 'them'
              } to:`}
        </DialogDescription>
        {count > 0 && (
          <PickerField
            value={replacementId}
            options={options}
            onChange={setReplacementId}
            label="Move issues to"
          />
        )}
        <div className="mt-2 flex justify-end gap-2">
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <Button
            variant="destructive"
            disabled={pending || !replacementId}
            onClick={() => onConfirm(replacementId)}
          >
            Delete status
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
