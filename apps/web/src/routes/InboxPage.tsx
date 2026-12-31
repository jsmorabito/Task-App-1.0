import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { cn } from 'cn';
import { AlarmClock, Archive, Check, Inbox, MoreHorizontal } from 'lucide-react';
import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router';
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
import { nameMentions } from '@task-app/shared/mentions';
import { nameImages } from '../lib/markdown/images';
import { windowScene } from '../lib/pixelArt';
import { useTabs } from '../lib/tabs';
import { toast } from '../lib/toast';
import { useSkyTime } from '../lib/theme';
import { useTRPC, type InboxItem } from '../lib/trpc';
import { ShortcutKeys } from '../components/ShortcutKeys';
import { SHORTCUTS } from '../lib/shortcuts';
import { useShortcut } from '../lib/useShortcut';
import { useListNavigation } from '../lib/useListNavigation';
import { useIsPhone } from '../lib/useViewport';
import { IssueDetailPage } from './IssueDetailPage';

/**
 * `/inbox` and `/inbox/:ref`. On desktop it is Linear's split view: the list on the left, the
 * opened issue (`:ref`) on the right. On phones there is no room for both, so a row opens the issue
 * page and a deep link to `/inbox/:ref` goes there too.
 *
 * Keyed by the tab, not by `location.key` like `IssueListPage`: opening a row changes the URL, and
 * the list must not remount (and lose its place) each time. Back to the inbox, or switching to its
 * tab, still restores the selection and scroll, from the tab's memory.
 */
export function InboxPage() {
  const { ref } = useParams();
  const { activeId } = useTabs();
  const isPhone = useIsPhone();
  if (isPhone && ref) return <Navigate to={`/issue/${ref}`} replace />;
  return <InboxList key={activeId} memoryKey={activeId} split={!isPhone} openRef={ref} />;
}

/**
 * Linear-style inbox, one's own: issues one is subscribed to that a colleague, Claude (MCP) or an
 * integration created, changed or commented on, or whose reminder came due, newest first, one row per issue showing its latest event. Opening a row marks it read; archiving
 * hides it until something new happens to the issue. Server side: `services/inbox.ts`.
 */
function InboxList({
  memoryKey,
  split,
  openRef,
}: {
  memoryKey: string;
  split: boolean;
  /** The issue shown in the preview pane (an identifier or uuid from the URL). */
  openRef: string | undefined;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const listKey = trpc.inbox.list.queryKey();
  const {
    data: items,
    isPending,
    error,
  } = useQuery(trpc.inbox.list.queryOptions(undefined, { refetchInterval: 30_000 }));

  // Optimistic: the row changes at once, then the list and the tab badge refetch.
  const patchCache = (ids: string[], change: (item: InboxItem) => InboxItem | null) =>
    queryClient.setQueryData(listKey, (old) =>
      old?.flatMap((item) => {
        if (!ids.includes(item.issue.id)) return [item];
        const next = change(item);
        return next ? [next] : [];
      }),
    );
  const settle = (errorToast: string) => ({
    meta: { errorToast },
    onSettled: () => queryClient.invalidateQueries(trpc.inbox.pathFilter()),
  });
  const markRead = useMutation(trpc.inbox.markRead.mutationOptions(settle("Couldn't mark read")));
  const markUnread = useMutation(
    trpc.inbox.markUnread.mutationOptions(settle("Couldn't mark unread")),
  );
  const archive = useMutation(trpc.inbox.archive.mutationOptions(settle("Couldn't archive")));
  const unarchive = useMutation(
    trpc.inbox.unarchive.mutationOptions(settle("Couldn't undo the archive")),
  );
  const markAllRead = useMutation(
    trpc.inbox.markAllRead.mutationOptions(settle("Couldn't mark all as read")),
  );
  const archiveAll = useMutation(trpc.inbox.archiveAll.mutationOptions(settle("Couldn't archive")));

  const setRead = (item: InboxItem, read: boolean) => {
    if (item.unread !== read) return;
    patchCache([item.issue.id], (i) => ({ ...i, unread: !read, unreadCount: read ? 0 : 1 }));
    (read ? markRead : markUnread).mutate({ refs: [item.issue.id] });
  };
  const ids = (items ?? []).map((i) => i.issue.id);
  const byId = (id: string | null) => items?.find((i) => i.issue.id === id);
  const opened = items?.find((i) => i.issue.identifier === openRef || i.issue.id === openRef);
  const listRef = useRef<HTMLDivElement>(null);

  // Moving between notifications replaces the history entry: Back leaves the inbox rather than
  // stepping through every issue previewed on the way.
  const show = useCallback(
    (item: InboxItem | undefined) =>
      navigate(item ? `/inbox/${item.issue.identifier}` : '/inbox', { replace: !!openRef }),
    [navigate, openRef],
  );
  const open = useCallback(
    (id: string) => {
      const item = items?.find((i) => i.issue.id === id);
      if (!item) return;
      if (item.unread) {
        patchCache([id], (i) => ({ ...i, unread: false, unreadCount: 0 }));
        markRead.mutate({ refs: [id] });
      }
      if (split) show(item);
      else navigate(`/issue/${item.issue.identifier}`);
    },
    [items, markRead, navigate, show, split],
  );
  // Double-click: the issue's own page in this tab, rather than the split view's preview.
  const openFull = useCallback(
    (id: string) => {
      const item = items?.find((i) => i.issue.id === id);
      if (item) navigate(`/issue/${item.issue.identifier}`);
    },
    [items, navigate],
  );

  // Arriving on a preview some other way (a deep link, Back) marks it read too — once per issue,
  // so pressing U on it afterwards sticks.
  const markedOnOpen = useRef<string | null>(null);
  useEffect(() => {
    if (!opened || markedOnOpen.current === opened.issue.id) return;
    markedOnOpen.current = opened.issue.id;
    if (!opened.unread) return;
    patchCache([opened.issue.id], (i) => ({ ...i, unread: false, unreadCount: 0 }));
    markRead.mutate({ refs: [opened.issue.id] });
  }, [opened]); // eslint-disable-line react-hooks/exhaustive-deps

  const archiveItem = (item: InboxItem) => {
    // Archiving the issue being previewed moves the preview on to its neighbor, like Linear.
    if (opened?.issue.id === item.issue.id) {
      const at = ids.indexOf(item.issue.id);
      const next = byId(ids[at + 1] ?? null) ?? byId(ids[at - 1] ?? null);
      if (next) open(next.issue.id);
      else show(undefined);
    }
    patchCache([item.issue.id], () => null);
    archive.mutate({ refs: [item.issue.id] });
    toast(`${item.issue.identifier} archived`, {
      id: 'inbox-archive', // a second archive replaces the toast rather than stacking
      action: { label: 'Undo', onClick: () => unarchive.mutate({ refs: [item.issue.id] }) },
    });
  };

  // With the preview open, j/k move it along with the selection.
  const followKeys = useCallback((id: string) => openRef && open(id), [openRef, open]);
  const nav = useListNavigation({
    ids,
    onOpen: open,
    memoryKey,
    scrollRef: split ? listRef : undefined,
    onKeySelect: split ? followKeys : undefined,
    anchorId: opened?.issue.id,
  });

  // E / U act on the selected row, else on the one being previewed.
  const target = () => byId(nav.selected) ?? opened;
  useShortcut(SHORTCUTS.inboxArchive, () => {
    const item = target();
    if (item) archiveItem(item);
  });
  useShortcut(SHORTCUTS.inboxToggleRead, () => {
    const item = target();
    if (item) setRead(item, item.unread);
  });
  useShortcut(SHORTCUTS.inboxAllRead, () => markAllRead.mutate());
  useShortcut(SHORTCUTS.inboxArchiveRead, () => archiveAll.mutate({ readOnly: true }));
  useShortcut(SHORTCUTS.back, () => show(undefined), { enabled: !!openRef });

  const unread = items?.filter((i) => i.unread).length ?? 0;

  const list = (
    <>
      <header className="sticky top-0 z-10 flex h-10 items-center gap-2 border-b border-border bg-background/90 px-4 backdrop-blur">
        <h1 className="text-sm font-medium">Inbox</h1>
        {unread > 0 && <span className="text-sm text-muted-foreground">{unread} unread</span>}
        <div className="ml-auto flex items-center gap-1">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label="Inbox actions">
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-44">
              <DropdownMenuItem disabled={unread === 0} onSelect={() => markAllRead.mutate()}>
                <Check /> Mark all as read
                <ShortcutKeys shortcut={SHORTCUTS.inboxAllRead} />
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={!items?.some((i) => !i.unread)}
                onSelect={() => archiveAll.mutate({ readOnly: true })}
              >
                <Archive /> Archive read
                <ShortcutKeys shortcut={SHORTCUTS.inboxArchiveRead} />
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
      {isPending && <Loading />}
      {items?.length === 0 && (
        <div className="flex flex-col items-center gap-2 px-4 py-16 text-center text-muted-foreground">
          <EmptyArt />
          <p className="text-base font-medium text-foreground desk:text-sm">You're all caught up</p>
          <p className="max-w-72 text-sm">
            What happens to the issues you follow shows up here: the ones you created, were assigned
            or commented on. So do your reminders.
          </p>
        </div>
      )}

      {items?.map((item) => (
        <InboxRow
          key={item.issue.id}
          item={item}
          rowProps={nav.rowProps(item.issue.id)}
          open={item.issue.id === opened?.issue.id}
          onOpen={() => open(item.issue.id)}
          onOpenFull={() => openFull(item.issue.id)}
          onToggleRead={() => setRead(item, item.unread)}
          onArchive={() => archiveItem(item)}
        />
      ))}

      {items && items.length > 0 && (
        <p className="hidden px-4 py-3 text-xs text-muted-foreground desk:block">
          <Kbd>E</Kbd> archive · <Kbd>U</Kbd> mark read / unread
        </p>
      )}
    </>
  );

  if (!split) return <div>{list}</div>;
  return (
    <div className="flex h-full">
      <div
        ref={listRef}
        className="w-[22rem] shrink-0 overflow-y-auto border-r border-border lg:w-96"
      >
        {list}
      </div>
      {/* Keyed so each issue starts at the top of the pane. */}
      <section key={openRef ?? ''} className="min-w-0 flex-1 overflow-y-auto">
        {openRef ? (
          <IssueDetailPage />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
            <EmptyArt />
            {items?.length ? 'Select a notification to see the issue' : null}
          </div>
        )}
      </section>
    </div>
  );
}

function InboxRow({
  item,
  open,
  rowProps,
  onOpen,
  onOpenFull,
  onToggleRead,
  onArchive,
}: {
  item: InboxItem;
  /** Shown in the preview pane. */
  open: boolean;
  rowProps: ReturnType<ReturnType<typeof useListNavigation>['rowProps']>;
  onOpen: () => void;
  onOpenFull: () => void;
  onToggleRead: () => void;
  onArchive: () => void;
}) {
  const { issue, latest } = item;
  return (
    <div
      {...rowProps}
      className={cn(
        'group relative scroll-mt-11 border-b border-border/60 data-[selected=true]:shadow-[inset_2px_0_0_var(--primary)]',
        open ? 'bg-accent' : 'data-[selected=true]:bg-accent/60',
      )}
    >
      <span
        aria-label={item.unread ? 'Unread' : undefined}
        className={cn(
          'absolute top-[15px] left-2 size-1.5 rounded-full desk:top-[13px]',
          item.unread && 'bg-primary',
        )}
      />
      {/* Not one big <Link> around the buttons: a button can't nest inside a link. */}
      <Link
        to={`/issue/${issue.identifier}`}
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
          e.preventDefault();
          onOpen();
        }}
        onDoubleClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
          onOpenFull();
        }}
        className="block min-w-0 py-2 pr-3 pl-5 text-base desk:py-1.5 desk:text-sm"
      >
        <span className="flex min-w-0 items-center gap-2">
          <span className="shrink-0 font-mono text-xs text-muted-foreground">
            {issue.identifier}
          </span>
          <span className={cn('min-w-0 flex-1 truncate', item.unread && 'font-medium')}>
            {issue.title}
          </span>
          <span className="flex shrink-0 items-center">
            <StatusIcon type={issue.state.type} />
          </span>
        </span>
        <span className="flex min-w-0 items-center gap-2 text-muted-foreground">
          <span className="min-w-0 flex-1 truncate">
            {latest.kind === 'reminder' ? (
              <>
                <AlarmClock className="mr-1 inline size-3.5 align-[-2px]" />
                {latest.source === 'mcp'
                  ? 'Claude set a reminder for this issue'
                  : 'You asked to be reminded about this issue'}
              </>
            ) : (
              <>
                <Actor actor={latest} />{' '}
                {latest.kind === 'comment' ? (
                  <>
                    {latest.mentionsMe ? 'mentioned you' : 'commented'}:{' '}
                    {nameMentions(nameImages(latest.body ?? ''))}
                  </>
                ) : latest.field === 'created' ? (
                  'created the issue'
                ) : (
                  describe({ field: latest.field ?? '', from: latest.from, to: latest.to })
                )}
              </>
            )}
          </span>
          <span className="shrink-0 text-xs">
            <When at={latest.createdAt} />
          </span>
        </span>
      </Link>
      {/* Over the time on hover, so the actions cost the text no width. */}
      <div className="absolute right-1 bottom-0.5 flex items-center rounded-md bg-accent desk:opacity-0 desk:group-hover:opacity-100 desk:group-data-[selected=true]:opacity-100 desk:has-focus-visible:opacity-100">
        <RowAction
          className="hidden desk:inline-flex"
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
          size="icon-sm"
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
