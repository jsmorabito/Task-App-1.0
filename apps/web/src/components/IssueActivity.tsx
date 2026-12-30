import { formatFuzzy, isFuzzyToken } from '@task-app/shared/fuzzy-date';
import { ArrowLeftRight, Copy, Link2, OctagonAlert, OctagonX } from 'lucide-react';
import type { ReactNode } from 'react';
import { formatMonthDay, formatTime, todayISO } from '../lib/dates';
import { PRIORITIES, STATE_TYPE_ORDER, type StateType } from '../lib/meta';
import { AVATARS } from '../lib/pixelArt';
import type { IssueDetail } from '../lib/trpc';
import { AssigneeIcon } from './AssigneeIcon';
import { PriorityIcon, StatusIcon } from './Icons';
import { LinkFavicon, linkLabel } from './IssueResources';
import { PixelSprite, usePixelArt } from './PixelSprite';

type HistoryRow = IssueDetail['history'][number];
type CommentRow = IssueDetail['comments'][number];

type Item =
  | { kind: 'history'; id: string; at: Date; row: HistoryRow }
  | { kind: 'created'; id: string; at: Date; source: string }
  | { kind: 'comment'; id: string; at: Date; row: CommentRow };

/**
 * The issue's activity, Linear-style: property changes as one-line events on a rail, comments as
 * bubbles, oldest first. Sized for both layouts (`text-base` on phones, `text-sm` from `md`).
 */
export function IssueActivity({ issue }: { issue: IssueDetail }) {
  const items: Item[] = [
    ...issue.history.map((row): Item => {
      if (row.field === 'created') {
        return { kind: 'created', id: row.id, at: row.createdAt, source: row.source };
      }
      return { kind: 'history', id: row.id, at: row.createdAt, row };
    }),
    ...issue.comments.map((row): Item => ({ kind: 'comment', id: row.id, at: row.createdAt, row })),
  ];
  // Issues from before the history existed have no "created" entry.
  if (!items.some((i) => i.kind === 'created')) {
    items.push({ kind: 'created', id: 'created', at: issue.createdAt, source: 'user' });
  }
  items.sort((a, b) => a.at.getTime() - b.at.getTime());

  return (
    <ol className="flex flex-col text-base desk:text-sm">
      {items.map((item, i) => (
        <Event key={item.id} item={item} last={i === items.length - 1} />
      ))}
    </ol>
  );
}

function Event({ item, last }: { item: Item; last: boolean }) {
  const icon = item.kind === 'history' ? historyIcon(item.row) : null;
  return (
    <li className="relative flex gap-3 pb-4 desk:gap-2.5 desk:pb-3">
      {/* The line down to the next event, behind the icon. */}
      {!last && <span className="absolute top-6 bottom-0 left-[6.5px] w-px bg-border desk:top-5" />}
      <span className="flex h-6 w-3.5 shrink-0 items-center justify-center desk:h-5">
        {icon ?? (
          <span className="size-2 rounded-full border-[1.5px] border-muted-foreground bg-background" />
        )}
      </span>
      <div className="min-w-0 flex-1 leading-6 desk:leading-5">
        {item.kind === 'comment' ? (
          <>
            <Meta source={item.row.source} at={item.at} />
            <p className="mt-1 rounded-2xl bg-panel px-3.5 py-2.5 break-words whitespace-pre-wrap desk:rounded-lg desk:px-3 desk:py-2">
              {item.row.body}
            </p>
          </>
        ) : (
          <p className="text-muted-foreground">
            <Actor source={item.kind === 'created' ? item.source : item.row.source} />{' '}
            {item.kind === 'created' ? 'created the issue' : describe(item.row)}
            <span aria-hidden> · </span>
            <When at={item.at} />
          </p>
        )}
      </div>
    </li>
  );
}

function Meta({ source, at }: { source: string; at: Date }) {
  return (
    <div className="text-muted-foreground">
      <Actor source={source} /> <span aria-hidden>·</span> <When at={at} />
    </div>
  );
}

/** Who a `source` is: 'user' is the owner, 'mcp' Claude, 'agent-chat' the in-app agent, else a connector. */
export function actorName(source: string) {
  if (source === 'user') return 'You';
  if (source === 'mcp') return 'Claude';
  if (source === 'agent-chat') return 'Agent';
  if (source === 'triage-rule') return 'Triage rule';
  return source.charAt(0).toUpperCase() + source.slice(1);
}

export function Actor({ source }: { source: string }) {
  const name = actorName(source);
  const pixel = usePixelArt();
  if (!pixel) return <span className="font-medium text-foreground">{name}</span>;
  // Humongous: a pixel avatar before the name (Obsidian's gem, a robot for Claude and the agent, a
  // plug for others).
  const avatar =
    source === 'user' || source === 'mcp' || source === 'obsidian'
      ? AVATARS[source]
      : source === 'agent-chat'
        ? AVATARS.mcp
        : AVATARS.connector;
  return (
    <span className="font-medium text-foreground">
      <PixelSprite sprite={avatar} className="mr-1 inline-block size-3.5 align-[-2px]" />
      {name}
    </span>
  );
}

const B = ({ children }: { children: ReactNode }) => (
  <span className="font-medium text-foreground">{children}</span>
);

const isStateType = (t: unknown): t is StateType =>
  typeof t === 'string' && (STATE_TYPE_ORDER as readonly string[]).includes(t);

export function historyIcon(row: Pick<HistoryRow, 'field' | 'from' | 'to'>): ReactNode {
  if (row.field === 'status') {
    const type = (row.to as { type?: unknown } | null)?.type;
    return isStateType(type) ? <StatusIcon type={type} /> : null;
  }
  if (row.field === 'link') return <Link2 className="size-3.5 text-muted-foreground" />;
  if (row.field === 'relation') {
    const kind = ((row.to ?? row.from) as RelationValue | null)?.kind;
    const Icon =
      kind === 'blockedBy'
        ? OctagonX
        : kind === 'blocking'
          ? OctagonAlert
          : kind === 'related'
            ? ArrowLeftRight
            : kind
              ? Copy
              : null;
    return Icon && <Icon className="size-3.5 text-muted-foreground" />;
  }
  if (row.field === 'assignee') {
    const kind = (row.to as { kind?: unknown } | null)?.kind;
    // 'owner' is how rows from before accounts name the one person there was.
    const shown = kind === 'agent' ? kind : kind === 'person' || kind === 'owner' ? 'person' : null;
    return <AssigneeIcon kind={shown} size={14} />;
  }
  if (row.field === 'priority' && typeof row.to === 'number') {
    return <PriorityIcon priority={row.to} />;
  }
  return null;
}

/** A `relation` row's value, from this issue's side (`services/history-diff.ts`). */
type RelationValue = {
  kind: 'blockedBy' | 'blocking' | 'related' | 'duplicateOf' | 'duplicates';
  identifier: string;
  title: string;
};

const nameOf = (v: unknown) =>
  v && typeof v === 'object' && 'name' in v ? String((v as { name: unknown }).name) : null;
const priorityLabel = (v: unknown) => PRIORITIES.find((p) => p.value === v)?.label ?? String(v);
const dateLabel = (v: unknown) => (typeof v === 'string' ? formatMonthDay(v) : null);
const targetLabel = (v: unknown) =>
  typeof v === 'string' && isFuzzyToken(v) ? formatFuzzy(v, todayISO()) : null;
const timeLabel = (v: unknown) => (typeof v === 'string' ? formatTime(v) : null);

/** The sentence after the actor, e.g. "changed status from Backlog to Todo". */
export function describe({
  field,
  from,
  to,
}: Pick<HistoryRow, 'field' | 'from' | 'to'>): ReactNode {
  switch (field) {
    case 'status':
      return (
        <>
          changed status from <B>{nameOf(from)}</B> to <B>{nameOf(to)}</B>
        </>
      );
    case 'priority':
      if (!to) return 'removed the priority';
      return from ? (
        <>
          changed priority from <B>{priorityLabel(from)}</B> to <B>{priorityLabel(to)}</B>
        </>
      ) : (
        <>
          set priority to <B>{priorityLabel(to)}</B>
        </>
      );
    case 'assignee':
      if (!to)
        return from ? (
          <>
            unassigned <B>{nameOf(from)}</B>
          </>
        ) : (
          'removed the assignee'
        );
      return from ? (
        <>
          changed the assignee from <B>{nameOf(from)}</B> to <B>{nameOf(to)}</B>
        </>
      ) : (
        <>
          assigned the issue to <B>{nameOf(to)}</B>
        </>
      );
    case 'dueDate':
      if (!to) return 'removed the due date';
      return from ? (
        <>
          changed the due date from <B>{dateLabel(from)}</B> to <B>{dateLabel(to)}</B>
        </>
      ) : (
        <>
          set the due date to <B>{dateLabel(to)}</B>
        </>
      );
    case 'dueTime':
      if (!to) return 'removed the due time';
      return from ? (
        <>
          changed the due time from <B>{timeLabel(from)}</B> to <B>{timeLabel(to)}</B>
        </>
      ) : (
        <>
          set the due time to <B>{timeLabel(to)}</B>
        </>
      );
    case 'target':
      if (!to) return 'removed the target date';
      return from ? (
        <>
          changed the target from <B>{targetLabel(from)}</B> to <B>{targetLabel(to)}</B>
        </>
      ) : (
        <>
          set the target to <B>{targetLabel(to)}</B>
        </>
      );
    case 'project':
    case 'milestone': {
      const [f, t] = [nameOf(from), nameOf(to)];
      if (!t) {
        return (
          <>
            removed the {field} <B>{f}</B>
          </>
        );
      }
      return f ? (
        <>
          moved from {field} <B>{f}</B> to <B>{t}</B>
        </>
      ) : (
        <>
          added to {field} <B>{t}</B>
        </>
      );
    }
    case 'team': {
      const was = (from as { identifier?: string } | null)?.identifier;
      const now = (to as { identifier?: string } | null)?.identifier;
      // Same team, new key (team settings): the identifier changed, the issue didn't move.
      if (was && now && nameOf(from) === nameOf(to)) {
        return (
          <>
            changed the identifier from <span className="font-mono">{was}</span> to{' '}
            <span className="font-mono">{now}</span>
          </>
        );
      }
      return (
        <>
          moved from team <B>{nameOf(from)}</B> to <B>{nameOf(to)}</B>
          {was && (
            <>
              {' '}
              (was <span className="font-mono">{was}</span>)
            </>
          )}
        </>
      );
    }
    case 'labels': {
      const { added = [], removed = [] } = (to ?? {}) as { added?: string[]; removed?: string[] };
      const list = (names: string[]) =>
        names.map((n, i) => (
          <span key={n}>
            {i > 0 && ', '}
            <B>{n}</B>
          </span>
        ));
      return (
        <>
          {added.length > 0 && (
            <>
              added {added.length > 1 ? 'labels' : 'label'} {list(added)}
            </>
          )}
          {added.length > 0 && removed.length > 0 && ' and '}
          {removed.length > 0 && (
            <>
              removed {removed.length > 1 ? 'labels' : 'label'} {list(removed)}
            </>
          )}
        </>
      );
    }
    case 'title':
      return (
        <>
          changed the title to <B>{String(to)}</B>
        </>
      );
    case 'description':
      return 'updated the description';
    case 'link': {
      const link = (to ?? from) as { url?: string; title?: string | null; iconUrl?: string | null };
      const name = (
        <B>
          <LinkFavicon src={link.iconUrl ?? null} className="mr-1 inline-block align-[-2px]" />
          {linkLabel({ url: link.url ?? '', title: link.title ?? null })}
        </B>
      );
      return to ? <>linked {name}</> : <>removed the link {name}</>;
    }
    case 'relation': {
      const r = (to ?? from) as RelationValue;
      const other = (
        <>
          <B>{r.identifier}</B> {r.title}
        </>
      );
      // Added / removed, per kind, read from this issue's side.
      const phrases: Record<RelationValue['kind'], [ReactNode, ReactNode]> = {
        blockedBy: [
          <>marked this as blocked by {other}</>,
          <>marked this as no longer blocked by {other}</>,
        ],
        blocking: [
          <>marked this as blocking {other}</>,
          <>marked this as no longer blocking {other}</>,
        ],
        related: [<>marked this as related to {other}</>, <>removed the relation to {other}</>],
        duplicateOf: [
          <>marked this as a duplicate of {other}</>,
          <>marked this as no longer a duplicate of {other}</>,
        ],
        duplicates: [
          <>marked {other} as a duplicate of this issue</>,
          <>marked {other} as no longer a duplicate of this issue</>,
        ],
      };
      return phrases[r.kind][to ? 0 : 1];
    }
    case 'deleted':
      return 'moved the issue to the trash';
    case 'restored':
      return 'restored the issue from the trash';
    default:
      return `changed ${field}`;
  }
}

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
const fullDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

/** "just now", "5 minutes ago", "yesterday", then a date — like Linear's timeline. */
export function When({ at }: { at: Date }) {
  const seconds = (Date.now() - at.getTime()) / 1000;
  const text =
    seconds < 60
      ? 'just now'
      : seconds < 3600
        ? relative.format(-Math.floor(seconds / 60), 'minute')
        : seconds < 86_400
          ? relative.format(-Math.floor(seconds / 3600), 'hour')
          : seconds < 7 * 86_400
            ? relative.format(-Math.floor(seconds / 86_400), 'day')
            : fullDate.format(at);
  return <time dateTime={at.toISOString()}>{text}</time>;
}
