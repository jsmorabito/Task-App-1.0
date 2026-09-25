import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  pointerWithin,
  rectIntersection,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragMoveEvent,
} from '@dnd-kit/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { CreateIssueDialog } from '../components/CreateIssueDialog';
import { PriorityIcon, StatusIcon } from '../components/Icons';
import { PriorityPicker, StatusPicker } from '../components/IssuePickers';
import { Loading } from '../components/Loading';
import { ViewSwitch } from '../components/ViewSwitch';
import { addDays, formatMonthDay, formatWeekday, isWeekend, todayISO } from '../lib/dates';
import { useTabs } from '../lib/tabs';
import { useTRPC, type IssueListItem } from '../lib/trpc';
import { useListNavigation } from '../lib/useListNavigation';

const DAYS_SHOWN = 7;

type Column = {
  key: string;
  title: string;
  subtitle?: string;
  /** The due date a card gets when dropped here; `null` clears it. Ignored if not droppable. */
  date: string | null;
  droppable: boolean;
  isToday?: boolean;
  dim?: boolean;
  issues: IssueListItem[];
};

/** Where a drag would land: a column, and how many other open cards sit above the drop point. */
type DropTarget = { column: string; index: number };

const isOpen = (issue: IssueListItem) =>
  issue.state.type !== 'completed' && issue.state.type !== 'canceled';

// sortOrder 0 means "never placed" (see schema.ts): those cards go after the placed ones.
const placedKey = (i: IssueListItem) => (i.sortOrder === 0 ? Infinity : i.sortOrder);
const priorityRank = (p: number) => (p === 0 ? 5 : p);

/** Open cards first; then the manual order; unplaced cards by priority (urgent first), then age. */
function byManualOrder(a: IssueListItem, b: IssueListItem) {
  const [ka, kb] = [placedKey(a), placedKey(b)];
  return (
    Number(isOpen(b)) - Number(isOpen(a)) ||
    (ka === kb ? 0 : ka < kb ? -1 : 1) ||
    priorityRank(a.priority) - priorityRank(b.priority) ||
    a.number - b.number
  );
}

/** Overdue is read-only, so it sorts by how late things are instead. */
const byDueDate = (a: IssueListItem, b: IssueListItem) =>
  (a.dueDate ?? '').localeCompare(b.dueDate ?? '') ||
  priorityRank(a.priority) - priorityRank(b.priority) ||
  a.number - b.number;

// The column under the pointer wins; the keyboard has no pointer, so fall back to overlap.
const collision: CollisionDetection = (args) => {
  const within = pointerWithin(args);
  return within.length ? within : rectIntersection(args);
};

/** How many open cards (other than the dragged one) the dragged card's center is below. */
function insertIndex(columnKey: string, draggedId: string, centerY: number) {
  const cards = document.querySelectorAll<HTMLElement>(
    `[data-column="${columnKey}"] [data-card-id]`,
  );
  let index = 0;
  for (const el of cards) {
    if (el.dataset.cardId === draggedId) continue;
    const rect = el.getBoundingClientRect();
    if (centerY > rect.top + rect.height / 2) index++;
  }
  return index;
}

function dropTargetOf(event: DragMoveEvent | DragEndEvent): DropTarget | null {
  const rect = event.active.rect.current.translated;
  if (!event.over || !rect) return null;
  const column = String(event.over.id);
  return {
    column,
    index: insertIndex(column, String(event.active.id), rect.top + rect.height / 2),
  };
}

/** Keyed like `IssueListPage`, for the same reason: `useListNavigation` reads its state on mount. */
export function WeekBoardPage() {
  const { key } = useLocation();
  const { tabs, activeId } = useTabs();
  const memoryKey = tabs.find((t) => t.id === activeId)?.locationKey ?? key;
  return <WeekBoard key={memoryKey} memoryKey={memoryKey} />;
}

type Nav = ReturnType<typeof useListNavigation>;

function WeekBoard({ memoryKey }: { memoryKey: string }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { teamKey } = useParams();

  const listInput = { teamKey, limit: 500 };
  const listKey = trpc.issue.list.queryKey(listInput);
  const { data: issues, isPending, error } = useQuery(trpc.issue.list.queryOptions(listInput));

  // A drop only changes due dates and order. Update the cache first so the card lands instantly,
  // and roll back if the server rejects it.
  const place = useMutation(
    trpc.issue.place.mutationOptions({
      onMutate: async ({ dueDate, ids }) => {
        await queryClient.cancelQueries({ queryKey: listKey });
        const previous = queryClient.getQueryData(listKey);
        const position = new Map(ids.map((id, i) => [id, i + 1]));
        queryClient.setQueryData(listKey, (old) =>
          old?.map((i) => {
            const sortOrder = position.get(i.id);
            return sortOrder === undefined ? i : { ...i, dueDate, sortOrder };
          }),
        );
        return { previous };
      },
      onError: (_err, _vars, ctx) => {
        if (ctx?.previous) queryClient.setQueryData(listKey, ctx.previous);
      },
      onSettled: () => queryClient.invalidateQueries(trpc.issue.pathFilter()),
    }),
  );

  const update = useMutation(
    trpc.issue.update.mutationOptions({
      onSettled: () => queryClient.invalidateQueries(trpc.issue.pathFilter()),
    }),
  );

  // The window is anchored to today (not stored as a date) so it stays correct across midnight.
  const [weekOffset, setWeekOffset] = useState(0);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [target, setTarget] = useState<DropTarget | null>(null);
  const [adding, setAdding] = useState<{ date: string | null } | null>(null);

  // Mouse drags start after a few pixels (so a click still opens the issue); touch drags start on
  // a short press-and-hold, so swiping the board still scrolls it.
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
  );

  const today = todayISO();
  const start = addDays(today, weekOffset * DAYS_SHOWN);
  const end = addDays(start, DAYS_SHOWN - 1);

  const columns = useMemo(() => {
    const all = issues ?? [];
    const days = Array.from({ length: DAYS_SHOWN }, (_, i) => addDays(start, i));
    const cols: Column[] = [
      {
        key: 'unscheduled',
        title: 'Unscheduled',
        date: null,
        droppable: true,
        issues: all.filter((i) => !i.dueDate && isOpen(i)).sort(byManualOrder),
      },
    ];

    // Open work whose day has passed would otherwise fall off the board once you page forward.
    const overdue = all.filter((i) => i.dueDate && i.dueDate < today && isOpen(i));
    if (overdue.length) {
      cols.push({
        key: 'overdue',
        title: 'Overdue',
        date: null,
        droppable: false,
        issues: overdue.sort(byDueDate),
      });
    }

    for (const day of days) {
      cols.push({
        key: day,
        title: formatWeekday(day),
        subtitle: formatMonthDay(day),
        date: day,
        droppable: true,
        isToday: day === today,
        dim: isWeekend(day),
        // Finished work stays on the day it was due; canceled work isn't shown.
        issues: all
          .filter((i) => i.dueDate === day && i.state.type !== 'canceled')
          .sort(byManualOrder),
      });
    }
    return cols;
  }, [issues, start, today]);

  const draggingIssue = issues?.find((i) => i.id === draggingId);

  // Cards in display order, per column: j/k walk a column, h/l cross columns.
  const navColumns = useMemo(() => columns.map((c) => c.issues.map((i) => i.id)), [columns]);
  const openIssue = useCallback(
    (id: string) => {
      const issue = issues?.find((i) => i.id === id);
      if (issue) navigate(`/issue/${issue.identifier}`);
    },
    [issues, navigate],
  );
  const nav = useListNavigation({ columns: navColumns, onOpen: openIssue, memoryKey });
  const cardProps = {
    nav,
    onChange: (id: string, patch: { stateId?: string; priority?: number }) =>
      update.mutate({ ref: id, patch }),
  };

  const onDragEnd = (event: DragEndEvent) => {
    const drop = dropTargetOf(event);
    setDraggingId(null);
    setTarget(null);

    const column = columns.find((c) => c.key === drop?.column);
    const issue = issues?.find((i) => i.id === event.active.id);
    if (!drop || !column?.droppable || !issue) return;

    const current = column.issues.filter(isOpen).map((i) => i.id);
    const ids = current.filter((id) => id !== issue.id);
    ids.splice(drop.index, 0, issue.id);

    const unchanged = (issue.dueDate ?? null) === column.date && ids.join() === current.join();
    if (!unchanged) place.mutate({ dueDate: column.date, ids });
  };

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-10 items-center gap-3 border-b border-border bg-background px-4">
        <h1 className="text-sm font-medium">{teamKey ? `${teamKey} issues` : 'All issues'}</h1>
        <ViewSwitch teamKey={teamKey} />
        <div className="ml-auto flex items-center gap-2">
          <span className="text-xs text-muted-foreground">
            {formatMonthDay(start)} – {formatMonthDay(end)}
          </span>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="outline"
                size="icon-sm"
                onClick={() => setWeekOffset((w) => w - 1)}
                aria-label="Previous week"
              >
                <ChevronLeft />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Previous week</TooltipContent>
          </Tooltip>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setWeekOffset(0)}
            disabled={!weekOffset}
          >
            Today
          </Button>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="outline"
                size="icon-sm"
                onClick={() => setWeekOffset((w) => w + 1)}
                aria-label="Next week"
              >
                <ChevronRight />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Next week</TooltipContent>
          </Tooltip>
        </div>
      </header>

      {error && (
        <p className="p-4 text-sm text-destructive">Couldn't load issues: {error.message}</p>
      )}
      {update.error && (
        <div className="flex items-center gap-2 px-4 pt-4 text-sm text-destructive">
          <p className="min-w-0 flex-1">Couldn't update issue: {update.error.message}</p>
          <Button variant="ghost" size="xs" onClick={() => update.reset()}>
            Dismiss
          </Button>
        </div>
      )}
      {isPending && <Loading />}

      {issues && (
        <DndContext
          sensors={sensors}
          collisionDetection={collision}
          onDragStart={(e) => setDraggingId(String(e.active.id))}
          onDragMove={(e) => {
            const next = dropTargetOf(e);
            setTarget((t) => (t?.column === next?.column && t?.index === next?.index ? t : next));
          }}
          onDragEnd={onDragEnd}
          onDragCancel={() => {
            setDraggingId(null);
            setTarget(null);
          }}
        >
          {/* While a card is held the whole board shows the grabbing cursor, not just the card. */}
          <div
            className={`flex min-h-0 flex-1 gap-3 overflow-x-auto p-4 ${draggingId ? 'cursor-grabbing' : ''}`}
          >
            {columns.map((column) => (
              <DayColumn
                key={column.key}
                column={column}
                draggingId={draggingId}
                insertAt={target?.column === column.key ? target.index : null}
                dragging={draggingId !== null}
                cardProps={cardProps}
                onAdd={() => setAdding({ date: column.date })}
              />
            ))}
          </div>
          {/* No drop animation: on release the card is already in its new place. */}
          <DragOverlay dropAnimation={null} className="cursor-grabbing">
            {draggingIssue && <CardBody issue={draggingIssue} lifted />}
          </DragOverlay>
        </DndContext>
      )}

      {adding && (
        <CreateIssueDialog
          defaultTeamKey={teamKey}
          defaultDueDate={adding.date ?? undefined}
          onClose={() => setAdding(null)}
        />
      )}
    </div>
  );
}

function DayColumn({
  column,
  draggingId,
  insertAt,
  dragging,
  cardProps,
  onAdd,
}: {
  column: Column;
  draggingId: string | null;
  insertAt: number | null;
  dragging: boolean;
  cardProps: CardProps;
  onAdd: () => void;
}) {
  const { setNodeRef } = useDroppable({ id: column.key, disabled: !column.droppable });
  const open = column.issues.filter(isOpen);
  const finished = column.issues.filter((i) => !isOpen(i));

  // Drop line: before the `insertAt`-th card that isn't the one being dragged (or at the end).
  const items: ReactNode[] = [];
  let seen = 0;
  for (const issue of open) {
    if (issue.id !== draggingId) {
      if (insertAt === seen) items.push(<DropLine key="drop-line" />);
      seen++;
    }
    items.push(
      <DraggableCard
        key={issue.id}
        issue={issue}
        dragging={draggingId === issue.id}
        {...cardProps}
      />,
    );
  }
  if (insertAt === seen) items.push(<DropLine key="drop-line" />);

  const addLabel = column.date ? `Add task for ${formatMonthDay(column.date)}` : 'Add task';

  return (
    <section
      ref={setNodeRef}
      data-column={column.key}
      className={`group/column flex w-60 shrink-0 flex-col rounded-lg border bg-panel ${
        insertAt !== null ? 'border-primary' : 'border-border'
      } ${column.dim ? 'opacity-80' : ''}`}
    >
      <div className="flex h-8 items-center gap-2 px-2.5 text-xs">
        <span
          className={`font-medium ${
            column.isToday ? 'text-primary' : column.key === 'overdue' ? 'text-destructive' : ''
          }`}
        >
          {column.title}
        </span>
        {column.subtitle && <span className="text-muted-foreground">{column.subtitle}</span>}
        {column.isToday && <Badge className="h-4 px-1.5 py-0 text-[10px]">Today</Badge>}
        <span className="ml-auto text-muted-foreground">{column.issues.length}</span>
        {column.droppable && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon-xs" onClick={onAdd} aria-label={addLabel}>
                <Plus />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{addLabel}</TooltipContent>
          </Tooltip>
        )}
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-1.5 pb-1.5">
        {items}
        {finished.map((issue) => (
          <DraggableCard key={issue.id} issue={issue} dragging={false} {...cardProps} />
        ))}
        {/* Linear-style "+" card: shown on column hover (always on touch, which has no hover). */}
        {column.droppable && !dragging && (
          <Button
            variant="ghost"
            onClick={onAdd}
            aria-label={addLabel}
            className="h-8 w-full shrink-0 border-border bg-background/60 text-muted-foreground opacity-0 group-hover/column:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
          >
            <Plus />
          </Button>
        )}
      </div>
    </section>
  );
}

const DropLine = () => <div className="h-0.5 shrink-0 rounded-full bg-primary" />;

type CardProps = {
  nav: Nav;
  onChange: (id: string, patch: { stateId?: string; priority?: number }) => void;
};

function DraggableCard({
  issue,
  dragging,
  nav,
  onChange,
}: { issue: IssueListItem; dragging: boolean } & CardProps) {
  const open = isOpen(issue);
  // Finished work stays put: it would vanish if dropped on Unscheduled, which lists open work.
  const { setNodeRef, listeners } = useDraggable({ id: issue.id, disabled: !open });
  return (
    <div
      ref={setNodeRef}
      data-card-id={open ? issue.id : undefined}
      {...nav.rowProps(issue.id)}
      {...listeners}
      className={`select-none [-webkit-touch-callout:none] ${open ? 'cursor-grab' : ''} ${
        dragging ? 'opacity-40' : ''
      }`}
    >
      <CardBody
        issue={issue}
        selected={nav.selected === issue.id}
        status={
          <StatusPicker
            variant="icon"
            teamId={issue.teamId}
            stateId={issue.stateId}
            state={issue.state}
            onChange={(stateId) => onChange(issue.id, { stateId })}
            shortcut="S"
            {...nav.pickerProps(issue.id, 'status')}
          />
        }
        priority={
          <PriorityPicker
            variant="icon"
            value={issue.priority}
            onChange={(priority) => onChange(issue.id, { priority })}
            shortcut="P"
            {...nav.pickerProps(issue.id, 'priority')}
          />
        }
      />
    </div>
  );
}

/**
 * A picker on a card. It must not start a drag: the press (on the trigger, or on the popover, whose
 * events bubble to the card through the portal) stops here, before the card's drag sensors.
 * The negative margins keep the 24px button from making the card's 16px footer row taller.
 */
function CardControl({ children }: { children: ReactNode }) {
  return (
    <span
      className="relative z-10 -my-1 flex"
      onMouseDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
    >
      {children}
    </span>
  );
}

/**
 * The card. Not one big `<Link>`, because the pickers are buttons and can't nest in a link: the
 * title is the link, stretched over the whole card (`after:inset-0`), with the pickers above it.
 * The drag overlay passes no pickers and gets plain icons.
 */
function CardBody({
  issue,
  lifted = false,
  selected = false,
  status,
  priority,
}: {
  issue: IssueListItem;
  lifted?: boolean;
  selected?: boolean;
  status?: ReactNode;
  priority?: ReactNode;
}) {
  const open = isOpen(issue);
  return (
    <div
      className={`relative flex flex-col gap-1 rounded-md border bg-background px-2.5 py-2 text-sm ${
        lifted ? 'border-primary shadow-lg' : selected ? 'border-muted-foreground' : 'border-border'
      }`}
    >
      <Link
        to={`/issue/${issue.identifier}`}
        // The browser's own link-drag would fight the sensors.
        draggable={false}
        className={`line-clamp-3 after:absolute after:inset-0 after:rounded-md ${
          open ? '' : 'text-muted-foreground line-through'
        }`}
      >
        {issue.title}
      </Link>
      <span className="flex items-center gap-2 text-xs text-muted-foreground">
        {status ? (
          <CardControl>
            <span className="-ml-1.5 flex">{status}</span>
          </CardControl>
        ) : (
          <StatusIcon type={issue.state.type} />
        )}
        <span className="font-mono">{issue.identifier}</span>
        <span className="ml-auto flex">
          {priority ? (
            <CardControl>
              <span className="-mr-1.5 flex">{priority}</span>
            </CardControl>
          ) : (
            <PriorityIcon priority={issue.priority} />
          )}
        </span>
      </span>
    </div>
  );
}
