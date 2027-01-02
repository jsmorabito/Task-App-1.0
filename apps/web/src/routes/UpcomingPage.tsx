import {
  DndContext,
  DragOverlay,
  MouseSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatFuzzy, relativeFuzzy } from '@task-app/shared/fuzzy-date';
import { cn } from 'cn';
import { ChevronLeft, ChevronRight, Plus, CalendarDays } from 'lucide-react';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { CreateIssueDialog } from '../components/CreateIssueDialog';
import { StatusIcon } from '../components/Icons';
import { PriorityPicker, StatusPicker } from '../components/IssuePickers';
import { IssueContextMenu } from '../components/IssueContextMenu';
import { IssueRow } from '../components/IssueRow';
import { EmptyState } from '../components/EmptyState';
import { Loading } from '../components/Loading';
import { UpcomingSwitch } from '../components/ViewSwitch';
import {
  addDays,
  addMonths,
  formatDayHeading,
  formatMonthDay,
  formatMonthYear,
  formatWeekday,
  fromISODate,
  isWeekend,
  monthGrid,
  todayISO,
} from '../lib/dates';
import { byManualOrder, isOpen, upcomingGroups } from '../lib/issueOrder';
import { useTabs } from '../lib/tabs';
import { useTRPC, type IssueListItem } from '../lib/trpc';
import { useIssueShortcuts } from '../lib/useIssueShortcuts';
import { useListNavigation } from '../lib/useListNavigation';
import { usePlaceIssues } from '../lib/usePlaceIssues';
import { useIsPhone } from '../lib/useViewport';

// The same input as the week board, so the three views share one cached list.
const LIST_INPUT = { teamKey: undefined, limit: 500 };

type Patch = { stateId?: string; priority?: number };

/** Keyed like `IssueListPage`, for the same reason: `useListNavigation` reads its state on mount. */
function useMemoryKey() {
  const { key } = useLocation();
  const { tabs, activeId } = useTabs();
  return tabs.find((t) => t.id === activeId)?.locationKey ?? key;
}

export function UpcomingListPage() {
  const memoryKey = useMemoryKey();
  return <UpcomingList key={memoryKey} memoryKey={memoryKey} />;
}

export function UpcomingMonthPage() {
  const memoryKey = useMemoryKey();
  return <MonthView key={memoryKey} memoryKey={memoryKey} />;
}

function useIssueData() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const query = useQuery(trpc.issue.list.queryOptions(LIST_INPUT));
  const update = useMutation(
    trpc.issue.update.mutationOptions({
      meta: { errorToast: "Couldn't update issue" },
      onSettled: () => queryClient.invalidateQueries(trpc.issue.pathFilter()),
    }),
  );
  const issues = query.data;
  const openIssue = useCallback(
    (id: string) => {
      const issue = issues?.find((i) => i.id === id);
      if (issue) navigate(`/issue/${issue.identifier}`);
    },
    [issues, navigate],
  );
  const patch = (id: string, changes: Patch) => update.mutate({ ref: id, patch: changes });
  return { ...query, openIssue, patch };
}

function Header({ children }: { children?: ReactNode }) {
  return (
    <header className="sticky top-0 z-10 flex h-10 shrink-0 items-center gap-3 border-b border-border bg-background/90 px-4 backdrop-blur">
      <h1 className="text-title font-semibold">Upcoming</h1>
      <UpcomingSwitch />
      {children}
    </header>
  );
}

function AddButton({ date, onAdd }: { date: string; onAdd: (date: string) => void }) {
  const label = `Add task for ${formatMonthDay(date)}`;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={() => onAdd(date)}
          aria-label={label}
          className="text-muted-foreground"
        >
          <Plus />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** "Next month", with the period itself beside a relative name ("This quarter  Q4 2026"). */
function TargetHeading({ target, today }: { target: string; today: string }) {
  const relative = relativeFuzzy(target, today);
  const label = formatFuzzy(target, today);
  return (
    <>
      <span>{relative}</span>
      {relative !== label && <span className="font-normal text-muted-foreground">{label}</span>}
    </>
  );
}

/** "Today" / "Tomorrow" / "Mon, Oct 5". */
function dayTitle(date: string, today: string) {
  if (date === today) return 'Today';
  if (date === addDays(today, 1)) return 'Tomorrow';
  return formatDayHeading(date, today);
}

/**
 * Open issues by when: overdue first, one group per due day, then issues with only a target date,
 * one group per target period (`upcomingGroups`).
 */
function UpcomingList({ memoryKey }: { memoryKey: string }) {
  const { data: issues, isPending, error, openIssue, patch } = useIssueData();
  const [adding, setAdding] = useState<string | null>(null);
  const today = todayISO();

  const groups = useMemo(() => upcomingGroups(issues ?? [], today), [issues, today]);

  const ids = useMemo(() => groups.flatMap((g) => g.issues.map((i) => i.id)), [groups]);
  const nav = useListNavigation({ ids, onOpen: openIssue, memoryKey });
  // Copy, favorite, delete, … act on the selected row (see `useIssueShortcuts`).
  useIssueShortcuts(issues?.find((i) => i.id === nav.selected));

  return (
    <div>
      <Header />
      {error && (
        <p className="p-4 text-sm text-destructive">Couldn't load issues: {error.message}</p>
      )}
      {isPending && <Loading />}
      {issues && groups.length === 0 && (
        <EmptyState icon={CalendarDays} title="Nothing scheduled">
          Give an issue a due date and it shows up here, on its day.
        </EmptyState>
      )}

      {groups.map((group) => (
        <section key={group.key}>
          <div className="flex h-8 items-center gap-2 bg-panel pr-2 pl-4 text-sm font-medium">
            {group.kind === 'day' ? (
              <>
                <span className={group.date === today ? 'text-primary' : ''}>
                  {dayTitle(group.date, today)}
                </span>
                {(group.date === today || group.date === addDays(today, 1)) && (
                  <span className="font-normal text-muted-foreground">
                    {formatDayHeading(group.date, today)}
                  </span>
                )}
              </>
            ) : group.kind === 'target' ? (
              <TargetHeading target={group.target} today={today} />
            ) : (
              <span className="text-destructive">Overdue</span>
            )}
            <span className="text-muted-foreground">{group.issues.length}</span>
            {group.kind === 'day' && (
              <span className="ml-auto flex">
                <AddButton date={group.date} onAdd={setAdding} />
              </span>
            )}
          </div>
          {group.issues.map((issue, i) => (
            <IssueRow
              key={issue.id}
              issue={issue}
              nav={nav}
              onPatch={patch}
              first={i === 0}
              // Overdue mixes days, so it keeps the date (or the missed target); a day's group shows
              // only the time.
              showTime={group.kind !== 'overdue'}
              showTarget={group.kind === 'overdue'}
            />
          ))}
        </section>
      ))}

      {adding && <CreateIssueDialog defaultDueDate={adding} onClose={() => setAdding(null)} />}
    </div>
  );
}

/**
 * A month calendar: six weeks, each day listing what is due on it. Drag an issue to another day to
 * reschedule it (it goes to the end of that day's order). On phones the cells only show dots, and
 * the selected day's issues are listed under the grid, like iOS Calendar.
 */
function MonthView({ memoryKey }: { memoryKey: string }) {
  const { data: issues, isPending, error, openIssue, patch } = useIssueData();
  const place = usePlaceIssues(LIST_INPUT);
  const phone = useIsPhone();
  const today = todayISO();

  // Anchored to today (not stored as a date), like the week board, so it survives midnight.
  const [monthOffset, setMonthOffset] = useState(0);
  const month = addMonths(today, monthOffset);
  const days = useMemo(() => monthGrid(month), [month]);
  const [picked, setPicked] = useState<string | null>(null);
  // Phones: the picked day, else today if it's in view, else the 1st.
  const selectedDay =
    picked && picked.slice(0, 7) === month.slice(0, 7)
      ? picked
      : today.slice(0, 7) === month.slice(0, 7)
        ? today
        : month;
  const [adding, setAdding] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [overDay, setOverDay] = useState<string | null>(null);

  const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 6 } }));

  // Finished work stays on its day; canceled work isn't shown (as on the week board).
  const byDay = useMemo(() => {
    const map = new Map<string, IssueListItem[]>();
    for (const issue of issues ?? []) {
      if (!issue.dueDate || issue.state.type === 'canceled') continue;
      map.set(issue.dueDate, [...(map.get(issue.dueDate) ?? []), issue]);
    }
    for (const list of map.values()) list.sort(byManualOrder);
    return map;
  }, [issues]);

  // Issues whose target is this month and that have no due day (a due date puts it on the grid).
  const monthTarget = month.slice(0, 7);
  const targeted = useMemo(
    () =>
      (issues ?? [])
        .filter((i) => i.targetDate === monthTarget && !i.dueDate && i.state.type !== 'canceled')
        .sort(byManualOrder),
    [issues, monthTarget],
  );

  // j/k walk a day, h/l cross days (week by week, as the grid reads). The target strip is the
  // first column on desktop.
  const columns = useMemo(
    () =>
      phone
        ? [(byDay.get(selectedDay) ?? []).map((i) => i.id)]
        : [targeted.map((i) => i.id), ...days.map((d) => (byDay.get(d) ?? []).map((i) => i.id))],
    [phone, byDay, days, selectedDay, targeted],
  );
  const nav = useListNavigation({ columns, onOpen: openIssue, memoryKey });
  useIssueShortcuts(issues?.find((i) => i.id === nav.selected));

  const onDragEnd = (event: DragEndEvent) => {
    setDraggingId(null);
    setOverDay(null);
    const day = event.over ? String(event.over.id) : null;
    const issue = issues?.find((i) => i.id === event.active.id);
    if (!day || !issue || issue.dueDate === day) return;
    const ids = (byDay.get(day) ?? []).filter(isOpen).map((i) => i.id);
    place.mutate({ dueDate: day, ids: [...ids, issue.id] });
  };

  const draggingIssue = issues?.find((i) => i.id === draggingId);
  const inMonth = (d: string) => d.slice(0, 7) === month.slice(0, 7);

  return (
    <div className="flex h-full flex-col">
      <Header>
        <div className="ml-auto flex items-center gap-2">
          <span className="hidden text-xs text-muted-foreground sm:inline">
            {formatMonthYear(month)}
          </span>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="outline"
                size="icon-sm"
                onClick={() => setMonthOffset((m) => m - 1)}
                aria-label="Previous month"
              >
                <ChevronLeft />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Previous month</TooltipContent>
          </Tooltip>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setMonthOffset(0);
              setPicked(null);
            }}
            disabled={!monthOffset}
          >
            Today
          </Button>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="outline"
                size="icon-sm"
                onClick={() => setMonthOffset((m) => m + 1)}
                aria-label="Next month"
              >
                <ChevronRight />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Next month</TooltipContent>
          </Tooltip>
        </div>
      </Header>

      {error && (
        <p className="p-4 text-sm text-destructive">Couldn't load issues: {error.message}</p>
      )}
      {isPending && <Loading />}

      {issues && phone && (
        <>
          <h2 className="px-4 pt-3 pb-2 text-base font-semibold">{formatMonthYear(month)}</h2>
          <div className="grid grid-cols-7 px-2 text-center text-xs text-muted-foreground">
            {days.slice(0, 7).map((d) => (
              <span key={d}>{formatWeekday(d).slice(0, 1)}</span>
            ))}
          </div>
          <div className="grid grid-cols-7 px-2 pb-2">
            {days.map((day) => (
              <PhoneDayCell
                key={day}
                day={day}
                issues={byDay.get(day) ?? []}
                isToday={day === today}
                selected={day === selectedDay}
                outside={!inMonth(day)}
                onSelect={() => {
                  if (!inMonth(day)) setMonthOffset((m) => m + (day < month ? -1 : 1));
                  setPicked(day);
                }}
              />
            ))}
          </div>
          <div className="flex h-8 items-center gap-2 border-t border-border bg-panel pr-2 pl-4 text-sm font-medium">
            <span className={selectedDay === today ? 'text-primary' : ''}>
              {dayTitle(selectedDay, today)}
            </span>
            <span className="text-muted-foreground">{(byDay.get(selectedDay) ?? []).length}</span>
            <span className="ml-auto flex">
              <AddButton date={selectedDay} onAdd={setAdding} />
            </span>
          </div>
          {(byDay.get(selectedDay) ?? []).map((issue, i) => (
            <IssueRow
              key={issue.id}
              issue={issue}
              nav={nav}
              onPatch={patch}
              first={i === 0}
              showTime
            />
          ))}
          {(byDay.get(selectedDay) ?? []).length === 0 && (
            <p className="p-4 text-sm text-muted-foreground">Nothing due.</p>
          )}
          {targeted.length > 0 && (
            <>
              <div className="flex h-8 items-center gap-2 border-t border-border bg-panel pr-2 pl-4 text-sm font-medium">
                <TargetHeading target={monthTarget} today={today} />
                <span className="text-muted-foreground">{targeted.length}</span>
              </div>
              {targeted.map((issue, i) => (
                <IssueRow
                  key={issue.id}
                  issue={issue}
                  nav={nav}
                  onPatch={patch}
                  first={i === 0}
                  showTime={false}
                />
              ))}
            </>
          )}
        </>
      )}

      {issues && !phone && (
        <DndContext
          sensors={sensors}
          collisionDetection={pointerWithin}
          onDragStart={(e) => setDraggingId(String(e.active.id))}
          onDragOver={(e) => setOverDay(e.over ? String(e.over.id) : null)}
          onDragEnd={onDragEnd}
          onDragCancel={() => {
            setDraggingId(null);
            setOverDay(null);
          }}
        >
          <div
            className={cn(
              'flex min-h-0 flex-1 flex-col overflow-y-auto',
              draggingId && 'cursor-grabbing',
            )}
          >
            {targeted.length > 0 && (
              <section
                aria-label={relativeFuzzy(monthTarget, today)}
                className="border-b border-border px-2 py-1.5"
              >
                <h2 className="px-1 pb-1 text-xs text-muted-foreground lowercase">
                  {relativeFuzzy(monthTarget, today)}
                </h2>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-x-2 gap-y-0.5">
                  {targeted.map((issue) => (
                    <DraggableChip
                      key={issue.id}
                      issue={issue}
                      dragging={draggingId === issue.id}
                      nav={nav}
                      onPatch={patch}
                    />
                  ))}
                </div>
              </section>
            )}
            <div className="sticky top-0 z-[5] grid grid-cols-7 border-b border-border bg-background text-xs text-muted-foreground">
              {days.slice(0, 7).map((d) => (
                <span key={d} className="px-2 py-1.5">
                  {formatWeekday(d)}
                </span>
              ))}
            </div>
            <div className="grid min-h-[38rem] flex-1 grid-cols-7 grid-rows-6">
              {days.map((day) => (
                <DayCell
                  key={day}
                  day={day}
                  issues={byDay.get(day) ?? []}
                  isToday={day === today}
                  outside={!inMonth(day)}
                  over={overDay === day && draggingIssue?.dueDate !== day}
                  dragging={draggingId}
                  nav={nav}
                  onPatch={patch}
                  onAdd={setAdding}
                />
              ))}
            </div>
          </div>
          <DragOverlay dropAnimation={null} className="cursor-grabbing">
            {draggingIssue && <ChipBody issue={draggingIssue} lifted />}
          </DragOverlay>
        </DndContext>
      )}

      {adding && <CreateIssueDialog defaultDueDate={adding} onClose={() => setAdding(null)} />}
    </div>
  );
}

type Nav = ReturnType<typeof useListNavigation>;

function DayCell({
  day,
  issues,
  isToday,
  outside,
  over,
  dragging,
  nav,
  onPatch,
  onAdd,
}: {
  day: string;
  issues: IssueListItem[];
  isToday: boolean;
  outside: boolean;
  over: boolean;
  dragging: string | null;
  nav: Nav;
  onPatch: (id: string, patch: Patch) => void;
  onAdd: (date: string) => void;
}) {
  const { setNodeRef } = useDroppable({ id: day });
  const date = fromISODate(day);
  return (
    <section
      ref={setNodeRef}
      aria-label={formatDayHeading(day)}
      className={cn(
        'group/day flex min-h-0 min-w-0 flex-col border-r border-b border-border [&:nth-child(7n)]:border-r-0',
        (outside || isWeekend(day)) && 'bg-panel/60',
        over && 'bg-accent shadow-[inset_0_0_0_1px_var(--primary)]',
      )}
    >
      <div className="flex h-7 shrink-0 items-center gap-1 pr-1 pl-2 text-xs">
        <span
          className={cn(
            'flex h-5 min-w-5 items-center justify-center rounded-full px-1 tabular-nums',
            isToday
              ? 'bg-primary font-medium text-primary-foreground'
              : outside
                ? 'text-muted-foreground'
                : '',
          )}
        >
          {date.getDate() === 1 ? formatMonthDay(day) : date.getDate()}
        </span>
        {!dragging && (
          <span className="ml-auto flex opacity-0 group-hover/day:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100">
            <AddButton date={day} onAdd={onAdd} />
          </span>
        )}
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-1 pb-1">
        {issues.map((issue) => (
          <DraggableChip
            key={issue.id}
            issue={issue}
            dragging={dragging === issue.id}
            nav={nav}
            onPatch={onPatch}
          />
        ))}
      </div>
    </section>
  );
}

function DraggableChip({
  issue,
  dragging,
  nav,
  onPatch,
}: {
  issue: IssueListItem;
  dragging: boolean;
  nav: Nav;
  onPatch: (id: string, patch: Patch) => void;
}) {
  const open = isOpen(issue);
  // Finished work stays put, as on the week board.
  const { setNodeRef, listeners } = useDraggable({ id: issue.id, disabled: !open });
  return (
    <IssueContextMenu issue={issue}>
      <div
        ref={setNodeRef}
        {...nav.rowProps(issue.id)}
        {...listeners}
        className={cn(
          'select-none [-webkit-touch-callout:none]',
          open && 'cursor-grab',
          dragging && 'opacity-40',
        )}
      >
        <ChipBody
          issue={issue}
          selected={nav.selected === issue.id}
          status={
            <StatusPicker
              variant="icon"
              teamId={issue.teamId}
              stateId={issue.stateId}
              state={issue.state}
              onChange={(stateId) => onPatch(issue.id, { stateId })}
              shortcut="S"
              {...nav.pickerProps(issue.id, 'status')}
            />
          }
          priority={
            <PriorityPicker
              variant="icon"
              value={issue.priority}
              onChange={(priority) => onPatch(issue.id, { priority })}
              shortcut="P"
              {...nav.pickerProps(issue.id, 'priority')}
            />
          }
        />
      </div>
    </IssueContextMenu>
  );
}

/**
 * A picker on a chip. As on the week board's cards, the press stops here (also for the popover,
 * whose events bubble through the portal) so it never reaches the chip's drag sensor.
 */
function ChipControl({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={cn('relative z-10 -mx-1 flex', className)}
      onMouseDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
    >
      {children}
    </span>
  );
}

/**
 * A chip: the title is the link, stretched over the chip (`after:inset-0`), with the pickers above
 * it — a picker is a button and can't nest in a link. The priority picker shows on hover or when
 * the chip is selected (so `P` has a trigger to open from); the drag overlay gets plain icons.
 */
function ChipBody({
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
      className={cn(
        'group/chip relative flex h-6 items-center gap-1.5 rounded-sm border px-1.5 text-xs',
        lifted
          ? 'border-primary bg-background shadow-lg'
          : selected
            ? 'border-muted-foreground bg-accent'
            : 'border-transparent hover:bg-accent',
      )}
    >
      {status ? <ChipControl>{status}</ChipControl> : <StatusIcon type={issue.state.type} />}
      <Link
        to={`/issue/${issue.identifier}`}
        // The browser's own link-drag would fight the sensors.
        draggable={false}
        title={`${issue.identifier} ${issue.title}`}
        className={cn(
          'min-w-0 flex-1 truncate after:absolute after:inset-0 after:rounded-sm',
          !open && 'text-muted-foreground line-through',
        )}
      >
        {issue.title}
      </Link>
      {priority && (
        <ChipControl
          className={cn(
            !selected &&
              'opacity-0 group-hover/chip:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100',
          )}
        >
          {priority}
        </ChipControl>
      )}
    </div>
  );
}

function PhoneDayCell({
  day,
  issues,
  isToday,
  selected,
  outside,
  onSelect,
}: {
  day: string;
  issues: IssueListItem[];
  isToday: boolean;
  selected: boolean;
  outside: boolean;
  onSelect: () => void;
}) {
  const open = issues.filter(isOpen).length;
  return (
    <Button
      variant="ghost"
      onClick={onSelect}
      aria-label={`${formatDayHeading(day)}, ${issues.length} due`}
      aria-pressed={selected}
      className="h-12 flex-col gap-1 rounded-lg p-0"
    >
      <span
        className={cn(
          'flex size-7 items-center justify-center rounded-full text-base tabular-nums desk:text-sm',
          selected
            ? isToday
              ? 'bg-primary font-semibold text-primary-foreground'
              : 'bg-foreground font-semibold text-background'
            : isToday
              ? 'font-semibold text-primary'
              : outside && 'text-muted-foreground',
        )}
      >
        {fromISODate(day).getDate()}
      </span>
      <span className="flex h-1.5 gap-0.5" aria-hidden>
        {/* One dot per open issue (up to 3); a hollow one when only finished work is due. */}
        {Array.from({ length: Math.min(open, 3) }, (_, i) => (
          <span key={i} className="size-1.5 rounded-full bg-muted-foreground" />
        ))}
        {open === 0 && issues.length > 0 && (
          <span className="size-1.5 rounded-full border border-muted-foreground" />
        )}
      </span>
    </Button>
  );
}
