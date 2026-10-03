import { formatFuzzy } from '@task-app/shared/fuzzy-date';
import { Link } from 'react-router';
import { Badge } from '@/components/ui/badge';
import { formatMonthDay, formatTime, todayISO } from '../lib/dates';
import type { IssueListItem } from '../lib/trpc';
import type { useListNavigation } from '../lib/useListNavigation';
import { IssueContextMenu } from './IssueContextMenu';
import { PriorityPicker, StatusPicker } from './IssuePickers';

type Patch = { stateId?: string; priority?: number };

/**
 * An issue list row: priority, identifier, status, title, labels and the due date (or, with
 * `showTime`, only the due time — for lists already grouped by day). Not one big <Link>: the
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
  const to = `/issue/${issue.identifier}`;
  const due = showTime
    ? issue.dueTime && formatTime(issue.dueTime)
    : issue.dueDate
      ? formatMonthDay(issue.dueDate)
      : showTarget && issue.targetDate && formatFuzzy(issue.targetDate, todayISO());
  return (
    <IssueContextMenu issue={issue}>
      <div
        {...nav.rowProps(issue.id)}
        // The highlight is the keyboard/pointer selection, so there is no separate :hover.
        // scroll-mt clears the sticky page header (40px); a group's first row also clears
        // the group header (32px), so scrolling up to it doesn't hide the header.
        className={`flex h-9 ${first ? 'scroll-mt-[4.5rem]' : 'scroll-mt-11'} items-center gap-1 border-b border-border/60 pl-3 pr-4 data-[selected=true]:bg-accent data-[selected=true]:shadow-[inset_2px_0_0_var(--primary)]`}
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
          className="flex h-full w-14 shrink-0 items-center pl-1 font-mono text-xs text-muted-foreground"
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
          {issue.labels.map((label) => (
            <Badge key={label.id} variant="outline" className="text-muted-foreground">
              {label.name}
            </Badge>
          ))}
          {due && (
            <span
              className={`${showTime ? 'w-16' : 'w-12'} shrink-0 text-right text-xs tabular-nums text-muted-foreground`}
              title={
                issue.dueDate
                  ? issue.dueTime
                    ? `${issue.dueDate} ${formatTime(issue.dueTime)}`
                    : issue.dueDate
                  : `Target ${issue.targetDate}`
              }
            >
              {due}
            </span>
          )}
        </Link>
      </div>
    </IssueContextMenu>
  );
}
