import { cn } from 'cn';
import { CircleAlert, TrendingUp, TriangleAlert } from 'lucide-react';
import {
  healthMeta,
  type InitiativeStatus,
  type ProjectHealth,
  type ProjectStatus,
  type StateType,
} from '../lib/meta';
import {
  MILESTONE,
  NO_PRIORITY,
  PROJECT_PAUSED,
  STATUS,
  URGENT,
  priorityBars,
} from '../lib/pixelArt';
import { PixelSprite, usePixelArt } from './PixelSprite';

// Colors come from theme tokens (see index.css) so the icons read on light and dark alike.
// They follow the state's *type*, not workflow_states.color. Under the Cartoon theme each one is
// drawn as pixel art instead (lib/pixelArt.ts), same size and colors.

export function StatusIcon({ type }: { type: StateType }) {
  const pixel = usePixelArt();
  if (pixel) return <PixelSprite sprite={STATUS[type]} />;
  const common = { width: 14, height: 14, viewBox: '0 0 14 14', fill: 'none', 'aria-hidden': true };
  switch (type) {
    case 'triage':
      // Triage: a ring with two opposing arrows — a shape of its own (see Console theme).
      return (
        <svg {...common}>
          <circle cx="7" cy="7" r="5.5" className="stroke-muted-foreground" strokeWidth="1.5" />
          <path
            d="M4.5 5.5h5m-1.25-1.25L9.5 5.5 8.25 6.75M9.5 8.5h-5m1.25-1.25L4.5 8.5l1.25 1.25"
            className="stroke-foreground"
            strokeWidth="1.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'backlog':
      return (
        <svg {...common}>
          <circle
            cx="7"
            cy="7"
            r="5.5"
            className="stroke-muted-foreground"
            strokeWidth="1.5"
            strokeDasharray="2 2"
          />
        </svg>
      );
    case 'unstarted':
      return (
        <svg {...common}>
          <circle cx="7" cy="7" r="5.5" className="stroke-muted-foreground" strokeWidth="1.5" />
        </svg>
      );
    case 'started':
      return (
        <svg {...common}>
          <circle cx="7" cy="7" r="5.5" className="stroke-started" strokeWidth="1.5" />
          <path d="M7 3.5a3.5 3.5 0 0 1 0 7z" className="fill-started" />
        </svg>
      );
    case 'completed':
      return (
        <svg {...common}>
          <circle cx="7" cy="7" r="6.25" className="fill-completed" />
          <path
            d="M4.3 7.2l1.8 1.8 3.6-3.8"
            className="stroke-background"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'canceled':
      return (
        <svg {...common}>
          <circle cx="7" cy="7" r="6.25" className="fill-muted-foreground" />
          <path
            d="M5 5l4 4M9 5l-4 4"
            className="stroke-background"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      );
  }
}

/** A project's own status — distinct set from an issue's workflow state type. "Planned" is the same
 * ring as an initiative's (and a to-do's); the dashed one means proposed or backlog. */
export function ProjectStatusIcon({ status }: { status: ProjectStatus }) {
  const pixel = usePixelArt();
  if (pixel) {
    const sprite =
      status === 'planned'
        ? STATUS.unstarted
        : status === 'paused'
          ? PROJECT_PAUSED
          : STATUS[status];
    return <PixelSprite sprite={sprite} />;
  }
  const common = { width: 14, height: 14, viewBox: '0 0 14 14', fill: 'none', 'aria-hidden': true };
  switch (status) {
    case 'planned':
      return (
        <svg {...common}>
          <circle cx="7" cy="7" r="5.5" className="stroke-muted-foreground" strokeWidth="1.5" />
        </svg>
      );
    case 'started':
      return (
        <svg {...common}>
          <circle cx="7" cy="7" r="5.5" className="stroke-started" strokeWidth="1.5" />
          <path d="M7 3.5a3.5 3.5 0 0 1 0 7z" className="fill-started" />
        </svg>
      );
    case 'paused':
      return (
        <svg {...common}>
          <circle cx="7" cy="7" r="5.5" className="stroke-muted-foreground" strokeWidth="1.5" />
          <path
            d="M5.5 5v4M8.5 5v4"
            className="stroke-muted-foreground"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'completed':
      return (
        <svg {...common}>
          <circle cx="7" cy="7" r="6.25" className="fill-completed" />
          <path
            d="M4.3 7.2l1.8 1.8 3.6-3.8"
            className="stroke-background"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'canceled':
      return (
        <svg {...common}>
          <circle cx="7" cy="7" r="6.25" className="fill-muted-foreground" />
          <path
            d="M5 5l4 4M9 5l-4 4"
            className="stroke-background"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      );
  }
}

// An initiative status borrows an issue state's shape, so the five differ by shape (the Console
// theme is one color) and get pixel sprites for free.
const INITIATIVE_STATE: Record<InitiativeStatus, StateType> = {
  proposed: 'backlog',
  planned: 'unstarted',
  active: 'started',
  completed: 'completed',
  canceled: 'canceled',
};

export function InitiativeStatusIcon({ status }: { status: InitiativeStatus }) {
  return <StatusIcon type={INITIATIVE_STATE[status]} />;
}

/** 0 none, 1 urgent, 2 high, 3 medium, 4 low. */
export function PriorityIcon({ priority }: { priority: number }) {
  const pixel = usePixelArt();
  if (pixel) {
    const label = ['No priority', 'Urgent', 'High', 'Medium', 'Low'][priority] ?? 'Low';
    const sprite =
      priority === 1
        ? URGENT
        : priority === 0
          ? NO_PRIORITY
          : PIXEL_BARS[priority === 2 ? 3 : priority === 3 ? 2 : 1];
    return <PixelSprite sprite={sprite} label={label} />;
  }
  if (priority === 1) {
    return (
      <svg width="14" height="14" viewBox="0 0 14 14" aria-label="Urgent">
        <rect x="1" y="1" width="12" height="12" rx="3" className="fill-urgent" />
        <path d="M7 4v4" className="stroke-background" strokeWidth="1.6" strokeLinecap="round" />
        <circle cx="7" cy="10" r="0.9" className="fill-background" />
      </svg>
    );
  }
  if (priority === 0) {
    return (
      <svg width="14" height="14" viewBox="0 0 14 14" aria-label="No priority">
        <path
          d="M2 7h10"
          className="stroke-muted-foreground"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  const filled = priority === 2 ? 3 : priority === 3 ? 2 : 1;
  const label = priority === 2 ? 'High' : priority === 3 ? 'Medium' : 'Low';
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-label={label}>
      {[0, 1, 2].map((i) => (
        <rect
          key={i}
          x={1.5 + i * 4}
          y={9 - i * 3}
          width="3"
          height={3 + i * 3}
          rx="0.8"
          className={i < filled ? 'fill-foreground' : 'fill-border'}
        />
      ))}
    </svg>
  );
}

const PIXEL_BARS = { 1: priorityBars(1), 2: priorityBars(2), 3: priorityBars(3) } as const;

/**
 * A project milestone: a diamond. Outline when nothing is done, half-filled once work is
 * completed, filled when every (non-canceled) issue is done. Without `progress`, just the outline.
 */
export function MilestoneIcon({ progress }: { progress?: { total: number; completed: number } }) {
  const pixel = usePixelArt();
  const done = !!progress && progress.total > 0 && progress.completed === progress.total;
  const partial = !!progress && progress.completed > 0 && !done;
  if (pixel) {
    return (
      <PixelSprite sprite={done ? MILESTONE.done : partial ? MILESTONE.partial : MILESTONE.none} />
    );
  }
  // Literal class names: Tailwind only generates classes it can find verbatim in the source.
  const outline = done
    ? 'fill-completed stroke-completed'
    : partial
      ? 'stroke-started'
      : 'stroke-muted-foreground';
  return (
    <svg width={14} height={14} viewBox="0 0 14 14" fill="none" aria-hidden>
      <path
        d="M7 1.5 12.5 7 7 12.5 1.5 7z"
        className={outline}
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {partial && <path d="M7 4.5 9.5 7 7 9.5z" className="fill-started" />}
    </svg>
  );
}

/** A project update's health: a trend arrow (on track), a warning (at risk) or an alert (off track). */
export function HealthIcon({ health, className }: { health: ProjectHealth; className?: string }) {
  const Icon =
    health === 'on_track' ? TrendingUp : health === 'at_risk' ? TriangleAlert : CircleAlert;
  return (
    <Icon aria-hidden className={cn('size-3.5 shrink-0', healthMeta(health).text, className)} />
  );
}
