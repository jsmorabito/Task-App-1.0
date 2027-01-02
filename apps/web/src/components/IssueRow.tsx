import { useMutation, useQueryClient } from '@tanstack/react-query';
import { formatFuzzy, isOverdue } from '@task-app/shared/fuzzy-date';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Badge } from '@/components/ui/badge';
import { formatMonthDay, formatTime, todayISO } from '../lib/dates';
import { endIssueDrag, startIssueDrag } from '../lib/issueDrag';
import { isOpen, isPastDue } from '../lib/issueOrder';
import { useTRPC, type IssueListItem } from '../lib/trpc';
import type { useListNavigation } from '../lib/useListNavigation';
import { useIsPhone } from '../lib/useViewport';
import { DueLabel } from './DueLabel';
import { IssueContextMenu, queueLabels } from './IssueContextMenu';
import { LabelDot, LabelPicker } from './Labels';
import { AssigneePicker, PriorityPicker, StatusPicker } from './IssuePickers';
import { RowBlocks } from './RowBlocks';

type Patch = { stateId?: string; priority?: number };

/**
 * An issue list row: priority, identifier, status, title, blocked / blocking chips, labels and
 * the due date (or, with `showTime`, only the due time — for lists already grouped by day). Not one big <Link>: the
 * pickers are buttons, and those can't nest inside a link.
 */
export function IssueRow({
  issue,
  nav,
  onPatch,
  first = false,
  showTime = false,
  showTarget = false,
}: {
  issue: IssueListItem;
  nav: ReturnType<typeof useListNavigation>;
  onPatch: (id: string, patch: Patch) => void;
  /** The first row under a group header, which it must also clear when scrolled to. */
  first?: boolean;
  showTime?: boolean;
  /** With no due date, show the target instead (Upcoming's Overdue: a missed target). */
  showTarget?: boolean;
}) {
  // Phone rows leave the labels (and blocked / blocking chips) out so the
  // title gets the width.
  const phone = useIsPhone();
  const to = `/issue/${issue.identifier}`;
  const today = todayISO();
  const due = showTime
    ? issue.dueTime && formatTime(issue.dueTime)
    : issue.dueDate
      ? formatMonthDay(issue.dueDate)
      : showTarget && issue.targetDate && formatFuzzy(issue.targetDate, today);
  // Under a day's heading (`showTime`) only the time shows, so there is no date to flag.
  const overdue =
    !showTime &&
    (issue.dueDate
      ? isPastDue(issue, today)
      : !!issue.targetDate && isOpen(issue) && isOverdue(issue.targetDate, today));
  return (
    <IssueContextMenu issue={issue}>
      <div
        {...nav.rowProps(issue.id)}
        // Drag a row onto a sidebar team to move it there (`SidebarTeamLink`).
        draggable={!phone}
        onDragStart={(e) => startIssueDrag(e, issue)}
        onDragEnd={endIssueDrag}
        // The highlight is the keyboard/pointer selection, so there is no separate :hover.
        // scroll-mt clears the sticky page header (40px); a group's first row also clears
        // the group header (32px), so scrolling up to it doesn't hide the header.
        className={`flex h-9 phone:h-11 ${first ? 'scroll-mt-[4.5rem]' : 'scroll-mt-11'} items-center gap-1 border-b border-border/60 pl-3 pr-4 data-[selected=true]:bg-accent data-[selected=true]:shadow-[inset_2px_0_0_var(--primary)]`}
      >
        <PriorityPicker
          variant="icon"
          value={issue.priority}
          onChange={(priority) => onPatch(issue.id, { priority })}
          shortcut="P"
          {...nav.pickerProps(issue.id, 'priority')}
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
          stateId={issue.stateId}
          state={issue.state}
          onChange={(stateId) => onPatch(issue.id, { stateId })}
          shortcut="S"
          {...nav.pickerProps(issue.id, 'status')}
        />
        <Link to={to} className="flex h-full min-w-0 flex-1 items-center gap-3 pl-1.5">
          <span className="min-w-0 flex-1 truncate">{issue.title}</span>
        </Link>
        {!phone && <RowBlocks issue={issue} to={to} />}
        {!phone && <RowLabels issue={issue} {...nav.pickerProps(issue.id, 'labels')} />}
        {!phone && <RowAssignee issue={issue} {...nav.pickerProps(issue.id, 'assignee')} />}
        {due && (
          <Link to={to} className="flex h-full shrink-0 items-center pl-3">
            <DueLabel
              overdue={overdue}
              className="min-w-16"
              title={
                issue.dueDate
                  ? issue.dueTime
                    ? `${issue.dueDate} ${formatTime(issue.dueTime)}`
                    : issue.dueDate
                  : `Target ${issue.targetDate}`
              }
            >
              {due}
            </DueLabel>
          </Link>
        )}
      </div>
    </IssueContextMenu>
  );
}

/** Assignee's icon at the end of the row; click it (or press A) to reassign. */
function RowAssignee({
  issue,
  open,
  onOpenChange,
}: {
  issue: IssueListItem;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const update = useMutation(
    trpc.issue.update.mutationOptions({
      meta: { errorToast: "Couldn't change the assignee" },
      onSuccess: () => queryClient.invalidateQueries(trpc.issue.pathFilter()),
    }),
  );
  return (
    <AssigneePicker
      variant="icon"
      assignee={issue.assignee}
      onChange={(assignee) => update.mutate({ ref: issue.id, patch: { assignee } })}
      shortcut="A"
      open={open}
      onOpenChange={onOpenChange}
    />
  );
}

/**
 * The row's labels, which are also the trigger of its label picker (click, or L on the selected
 * row). Toggles show at once and are written one at a time (`queueLabels`), each building on the
 * last rather than on the row, which only catches up on the refetch.
 */
function RowLabels({
  issue,
  open,
  onOpenChange,
}: {
  issue: IssueListItem;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const update = useMutation(
    trpc.issue.update.mutationOptions({
      meta: { errorToast: "Couldn't update labels" },
      onSuccess: () => queryClient.invalidateQueries(trpc.issue.pathFilter()),
    }),
  );
  // Toggles show at once from `local`; it gives way to the row once the picker is closed and
  // every write has settled (its refetch included, or a failure has toasted).
  const [local, setLocal] = useState<string[] | null>(null);
  const pending = useRef(0);
  const openRef = useRef(open);
  openRef.current = open;
  useEffect(() => {
    if (!open && pending.current === 0) setLocal(null);
  }, [open]);
  const names = local ?? issue.labels.map((l) => l.name);
  const labels = names.map(
    (name) => issue.labels.find((l) => l.name.toLowerCase() === name.toLowerCase()) ?? { name },
  );

  return (
    <LabelPicker
      scope={{ teamId: issue.teamId }}
      labels={labels}
      align="end"
      open={open}
      onOpenChange={onOpenChange}
      onChange={(next) => {
        setLocal(next);
        pending.current++;
        queueLabels(issue.id, () =>
          update.mutateAsync({ ref: issue.id, patch: { labels: next } }).finally(() => {
            if (--pending.current === 0 && !openRef.current) setLocal(null);
          }),
        );
      }}
    >
      <span
        className={`flex h-full shrink-0 cursor-pointer items-center gap-1.5 ${labels.length ? 'pl-2' : ''}`}
      >
        {labels.map((label) => (
          <Badge key={label.name} variant="outline" className="gap-1.5 text-muted-foreground">
            <LabelDot color={'color' in label ? label.color : undefined} className="size-2" />
            {label.name}
          </Badge>
        ))}
      </span>
    </LabelPicker>
  );
}
