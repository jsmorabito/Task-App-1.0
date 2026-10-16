import { OctagonAlert, OctagonX, type LucideIcon } from 'lucide-react';
import type { SyntheticEvent } from 'react';
import { Link } from 'react-router';
import { Badge } from '@/components/ui/badge';
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card';
import type { IssueListItem } from '../lib/trpc';
import { PriorityIcon, StatusIcon } from './Icons';

type Blocking = IssueListItem['blockedBy'][number];

const stop = (e: SyntheticEvent) => e.stopPropagation();

/**
 * Linear's blocked / blocking chips on a list row: an icon and a count, and on hover a card listing
 * those issues (each opens it). Only open relations reach the row (`openBlocks` on the server). The
 * two differ by shape, not only color, so they still read in the Console theme. Desktop only: a
 * hover card can't open on touch.
 */
export function RowBlocks({ issue, to }: { issue: IssueListItem; to: string }) {
  if (!issue.blockedBy.length && !issue.blocking.length) return null;
  return (
    <span className="flex h-full shrink-0 items-center gap-1.5 pl-2">
      <BlockChip
        issues={issue.blockedBy}
        heading="Blocked by"
        Icon={OctagonX}
        iconClass="text-destructive"
        to={to}
      />
      <BlockChip
        issues={issue.blocking}
        heading="Blocking"
        Icon={OctagonAlert}
        iconClass="text-muted-foreground"
        to={to}
      />
    </span>
  );
}

function BlockChip({
  issues,
  heading,
  Icon,
  iconClass,
  to,
}: {
  issues: Blocking[];
  heading: string;
  Icon: LucideIcon;
  iconClass: string;
  to: string;
}) {
  if (!issues.length) return null;
  const label = `${heading} ${issues.length} ${issues.length === 1 ? 'issue' : 'issues'}`;
  return (
    <HoverCard openDelay={250} closeDelay={100}>
      <HoverCardTrigger asChild>
        <Badge variant="outline" className="tabular-nums text-muted-foreground" asChild>
          <Link to={to} aria-label={label}>
            <Icon className={iconClass} />
            {issues.length}
          </Link>
        </Badge>
      </HoverCardTrigger>
      <HoverCardContent
        align="end"
        className="w-80 p-1"
        // Portaled, but React events still bubble to the row: a right-click or drag in the card
        // would open the row's issue menu or start dragging the row's issue.
        onContextMenu={stop}
        onPointerDown={stop}
        onDragStart={stop}
      >
        <div className="px-2 pb-1 pt-1.5 text-xs text-muted-foreground">{heading}</div>
        {issues.map((other) => (
          <Link
            key={other.id}
            to={`/issue/${other.identifier}`}
            className="flex h-8 items-center gap-2 rounded-md px-2 hover:bg-accent"
          >
            <span className="flex shrink-0">
              <StatusIcon type={other.state.type} />
            </span>
            <span className="shrink-0 font-mono text-xs text-muted-foreground">
              {other.identifier}
            </span>
            <span className="min-w-0 flex-1 truncate">{other.title}</span>
            {other.priority > 0 && (
              <span className="flex shrink-0">
                <PriorityIcon priority={other.priority} />
              </span>
            )}
          </Link>
        ))}
      </HoverCardContent>
    </HoverCard>
  );
}
