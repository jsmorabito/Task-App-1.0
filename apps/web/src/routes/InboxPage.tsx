import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { cn } from 'cn';
import { AlarmClock, Archive, Check, Inbox, MoreHorizontal, Undo2 } from 'lucide-react';
import { useCallback, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Kbd } from '@/components/ui/kbd';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Actor, describe, When } from '../components/IssueActivity';
import { StatusIcon } from '../components/Icons';
import { Loading } from '../components/Loading';
import { PixelSprite, usePixelArt } from '../components/PixelSprite';
import { windowScene } from '../lib/pixelArt';
import { useTabs } from '../lib/tabs';
import { useSkyTime } from '../lib/theme';
import { useTRPC, type InboxItem } from '../lib/trpc';
import { useHotkey } from '../lib/useHotkey';
import { useListNavigation } from '../lib/useListNavigation';

/** Keyed like `IssueListPage`, so Back and tab switches restore the selection and scroll. */
export function InboxPage() {
  const { key } = useLocation();
  const { tabs, activeId } = useTabs();
  const memoryKey = tabs.find((t) => t.id === activeId)?.locationKey ?? key;
  return <InboxList key={memoryKey} memoryKey={memoryKey} />;
}

/**
 * Linear-style inbox: issues that Claude (MCP) or an integration created, changed or commented on,
 * or whose reminder came due, newest first, one row per issue showing its latest event. Opening a row marks it read; archiving
 * hides it until something new happens to the issue. Server side: `services/inbox.ts`.
 */
function InboxList({ memoryKey }: { memoryKey: string }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const listKey = trpc.inbox.list.queryKey();
  const {
    data: items,
    isPending,
    error,
  } = useQuery(trpc.inbox.list.queryOptions(undefined, { refetchInterval: 30_000 }));
  const [archived, setArchived] = useState<InboxItem | null>(null);

  // Optimistic: the row changes at once, then the list and the tab badge refetch.
  const patchCache = (ids: string[], change: (item: InboxItem) => InboxItem | null) =>
    queryClient.setQueryData(listKey, (old) =>
      old?.flatMap((item) => {
        if (!ids.includes(item.issue.id)) return [item];
        const next = change(item);
        return next ? [next] : [];
      }),
    );
  const settle = { onSettled: () => queryClient.invalidateQueries(trpc.inbox.pathFilter()) };
  const markRead = useMutation(trpc.inbox.markRead.mutationOptions(settle));
  const markUnread = useMutation(trpc.inbox.markUnread.mutationOptions(settle));
  const archive = useMutation(trpc.inbox.archive.mutationOptions(settle));
  const unarchive = useMutation(trpc.inbox.unarchive.mutationOptions(settle));
  const markAllRead = useMutation(trpc.inbox.markAllRead.mutationOptions(settle));
  const archiveAll = useMutation(trpc.inbox.archiveAll.mutationOptions(settle));

  const setRead = (item: InboxItem, read: boolean) => {
    if (item.unread !== read) return;
    patchCache([item.issue.id], (i) => ({ ...i, unread: !read, unreadCount: read ? 0 : 1 }));
    (read ? markRead : markUnread).mutate({ refs: [item.issue.id] });
  };
  const archiveItem = (item: InboxItem) => {
    patchCache([item.issue.id], () => null);
    archive.mutate({ refs: [item.issue.id] });
    setArchived(item);
  };
  const undoArchive = () => {
    if (!archived) return;
    unarchive.mutate({ refs: [archived.issue.id] });
    setArchived(null);
  };

  const ids = (items ?? []).map((i) => i.issue.id);
  const byId = (id: string | null) => items?.find((i) => i.issue.id === id);
  const open = useCallback(
    (id: string) => {
      const item = items?.find((i) => i.issue.id === id);
      if (!item) return;
      if (item.unread) markRead.mutate({ refs: [id] });
      navigate(`/issue/${item.issue.identifier}`);
    },
    [items, markRead, navigate],
  );
  const nav = useListNavigation({ ids, onOpen: open, memoryKey });

  useHotkey('e', () => {
    const item = byId(nav.selected);
    if (item) archiveItem(item);
  });
  useHotkey('u', () => {
    const item = byId(nav.selected);
    if (item) setRead(item, item.unread);
  });

  const unread = items?.filter((i) => i.unread).length ?? 0;
  const failed = [markRead, markUnread, archive, unarchive, markAllRead, archiveAll].find(
    (m) => m.error,
  );

  return (
    <div>
      <header className="sticky top-0 z-10 flex h-10 items-center gap-2 border-b border-border bg-background/90 px-4 backdrop-blur">
        <h1 className="text-sm font-medium">Inbox</h1>
        {unread > 0 && <span className="text-sm text-muted-foreground">{unread} unread</span>}
        <div className="ml-auto flex items-center gap-1">
          {archived && (
            <Button variant="ghost" size="sm" onClick={undoArchive}>
              <Undo2 /> Undo archive
            </Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label="Inbox actions">
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-44">
              <DropdownMenuItem disabled={unread === 0} onSelect={() => markAllRead.mutate()}>
                <Check /> Mark all as read
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={!items?.some((i) => !i.unread)}
                onSelect={() => archiveAll.mutate({ readOnly: true })}
              >
                <Archive /> Archive read
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={!items?.length}
                onSelect={() => archiveAll.mutate({ readOnly: false })}
              >
                <Archive /> Archive all
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      {error && (
        <p className="p-4 text-sm text-destructive">Couldn't load the inbox: {error.message}</p>
      )}
      {failed?.error && (
        <p className="p-4 text-sm text-destructive">
          Couldn't update the inbox: {failed.error.message}
        </p>
      )}
      {isPending && <Loading />}
      {items?.length === 0 && (
        <div className="flex flex-col items-center gap-2 px-4 py-16 text-center text-muted-foreground">
          <EmptyArt />
          <p className="text-base font-medium text-foreground md:text-sm">You're all caught up</p>
          <p className="max-w-72 text-sm">
            Issues that Claude or an integration creates, changes or comments on show up here, and
            so do your reminders.
          </p>
        </div>
      )}

      {items?.map((item) => (
        <InboxRow
          key={item.issue.id}
          item={item}
          rowProps={nav.rowProps(item.issue.id)}
          onOpen={() => open(item.issue.id)}
          onToggleRead={() => setRead(item, item.unread)}
          onArchive={() => archiveItem(item)}
        />
      ))}

      {items && items.length > 0 && (
        <p className="hidden px-4 py-3 text-xs text-muted-foreground md:block">
          <Kbd>E</Kbd> archive · <Kbd>U</Kbd> mark read / unread
        </p>
      )}
    </div>
  );
}

function InboxRow({
  item,
  rowProps,
  onOpen,
  onToggleRead,
  onArchive,
}: {
  item: InboxItem;
  rowProps: ReturnType<ReturnType<typeof useListNavigation>['rowProps']>;
  onOpen: () => void;
  onToggleRead: () => void;
  onArchive: () => void;
}) {
  const { issue, latest } = item;
  return (
    <div
      {...rowProps}
      className="group flex scroll-mt-11 items-center gap-2 border-b border-border/60 pr-2 pl-3 data-[selected=true]:bg-accent data-[selected=true]:shadow-[inset_2px_0_0_var(--primary)] md:pr-4"
    >
      <span
        aria-label={item.unread ? 'Unread' : undefined}
        className={cn('size-2 shrink-0 rounded-full', item.unread && 'bg-primary')}
      />
      {/* Not one big <Link> around the buttons: a button can't nest inside a link. */}
      <Link
        to={`/issue/${issue.identifier}`}
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
          e.preventDefault();
          onOpen();
        }}
        className="flex min-w-0 flex-1 items-start gap-2.5 py-2.5 md:py-2"
      >
        <span className="flex h-6 items-center md:h-5">
          <StatusIcon type={issue.state.type} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col text-base md:text-sm">
          <span className="flex min-w-0 items-baseline gap-2">
            <span className="shrink-0 font-mono text-xs text-muted-foreground">
              {issue.identifier}
            </span>
            <span className={cn('min-w-0 flex-1 truncate', item.unread && 'font-medium')}>
              {issue.title}
            </span>
          </span>
          <span className="truncate text-muted-foreground">
            {latest.kind === 'reminder' ? (
              <>
                <AlarmClock className="mr-1 inline size-3.5 align-[-2px]" />
                {latest.source === 'mcp'
                  ? 'Claude set a reminder for this issue'
                  : 'You asked to be reminded about this issue'}
              </>
            ) : (
              <>
                <Actor source={latest.source} />{' '}
                {latest.kind === 'comment' ? (
                  <>commented: {latest.body}</>
                ) : latest.field === 'created' ? (
                  'created the issue'
                ) : (
                  describe({ field: latest.field ?? '', from: latest.from, to: latest.to })
                )}
              </>
            )}
          </span>
        </span>
        <span className="flex h-6 shrink-0 items-center text-xs text-muted-foreground md:h-5">
          <When at={latest.createdAt} />
        </span>
      </Link>
      <div className="flex shrink-0 items-center md:opacity-0 md:group-hover:opacity-100 md:group-data-[selected=true]:opacity-100 md:has-focus-visible:opacity-100">
        <RowAction
          className="hidden md:inline-flex"
          label={item.unread ? 'Mark as read' : 'Mark as unread'}
          shortcut="U"
          onClick={onToggleRead}
        >
          <Check />
        </RowAction>
        <RowAction label="Archive" shortcut="E" onClick={onArchive}>
          <Archive />
        </RowAction>
      </div>
    </div>
  );
}

function RowAction({
  className,
  label,
  shortcut,
  onClick,
  children,
}: {
  className?: string;
  label: string;
  shortcut: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={label}
          onClick={onClick}
          className={cn('text-muted-foreground', className)}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        {label} <Kbd>{shortcut}</Kbd>
      </TooltipContent>
    </Tooltip>
  );
}

const WINDOW = { day: windowScene(false), night: windowScene(true) };

/** The empty inbox's picture: an inbox icon, or under Humongous a window onto the current sky. */
function EmptyArt() {
  const pixel = usePixelArt();
  const time = useSkyTime();
  if (!pixel) return <Inbox className="size-8" strokeWidth={1.5} />;
  return <PixelSprite sprite={WINDOW[time]} scale={3} className="mb-2" />;
}
