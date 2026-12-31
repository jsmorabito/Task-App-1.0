import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  isShown,
  mergeSidebar,
  SIDEBAR_ITEMS,
  type SidebarEntry,
  type SidebarGroup,
  type SidebarItemId,
  type SidebarShow,
} from '@task-app/shared/sidebar';
import {
  Box,
  CalendarDays,
  CircleUser,
  Copy,
  Inbox,
  ListChecks,
  Sparkles,
  Split,
  StepForward,
  Target,
  type LucideIcon,
} from 'lucide-react';
import { useLocation } from 'react-router';
import { useRole } from './auth';
import type { NavIconName } from './pixelArt';
import { useTRPC } from './trpc';
import { useInboxUnreadCount } from './useInboxUnreadCount';
import { useTriageCounts } from './useTriageCounts';

/** How each page of the sidebar looks and where it leads; the agent is a panel, not a page. */
const PAGES: Record<
  SidebarItemId,
  { label: string; icon: LucideIcon; pixel: NavIconName; to: string | null }
> = {
  inbox: { label: 'Inbox', icon: Inbox, pixel: 'inbox', to: '/inbox' },
  'my-issues': { label: 'My issues', icon: CircleUser, pixel: 'person', to: '/my-issues' },
  checklist: { label: 'Checklist', icon: ListChecks, pixel: 'checklist', to: '/checklist' },
  agent: { label: 'Agent', icon: Sparkles, pixel: 'sparkle', to: null },
  triage: { label: 'Triage', icon: Split, pixel: 'split', to: '/triage' },
  'all-issues': { label: 'All issues', icon: Copy, pixel: 'issues', to: '/' },
  upcoming: { label: 'Upcoming', icon: CalendarDays, pixel: 'calendar', to: '/upcoming' },
  projects: { label: 'Projects', icon: Box, pixel: 'projects', to: '/projects' },
  'next-actions': {
    label: 'Next actions',
    icon: StepForward,
    pixel: 'next',
    to: '/projects/next',
  },
  initiatives: { label: 'Initiatives', icon: Target, pixel: 'initiatives', to: '/initiatives' },
};

const GROUP = new Map(SIDEBAR_ITEMS.map((item) => [item.id, item]));

export type SidebarPage = (typeof PAGES)[SidebarItemId] & {
  id: SidebarItemId;
  group: SidebarGroup;
  /** It can carry a count. */
  badge: boolean;
  show: SidebarShow;
  count: number;
  /** Has its row now: by choice, by its count, or because it is the page on screen. */
  visible: boolean;
};

/** Next actions is a view of Projects, but has its own row; everything else owns what is below it. */
function isCurrent(id: SidebarItemId, to: string | null, pathname: string) {
  if (to === null) return false;
  if (id === 'all-issues') return pathname === '/';
  if (id === 'projects') return pathname === to;
  return pathname === to || pathname.startsWith(`${to}/`);
}

/**
 * Whether to offer the agent: not to someone it can't answer. The server owner always sees it, because
 * the panel tells them what is missing.
 */
export function useAgentOffered() {
  const trpc = useTRPC();
  const { isServerOwner } = useRole();
  const { data } = useQuery(trpc.agent.status.queryOptions(undefined, { staleTime: 60_000 }));
  return isServerOwner || !!data?.configured;
}

/** The person's sidebar, in their order; undefined until it has loaded. */
export function useSidebarPages(): SidebarPage[] | undefined {
  const trpc = useTRPC();
  const { data, isError } = useQuery(trpc.sidebar.get.queryOptions());
  const agent = useAgentOffered();
  const unread = useInboxUnreadCount();
  const triage = useTriageCounts();
  const { pathname } = useLocation();
  // Better the short one than no navigation at all.
  const items = data?.items ?? (isError ? mergeSidebar(null, false) : undefined);
  return items
    ?.filter(({ id }) => id !== 'agent' || agent)
    .map(({ id, show }) => {
      const { group, badge = false } = GROUP.get(id)!;
      const count = id === 'inbox' ? unread : id === 'triage' ? (triage?.total ?? 0) : 0;
      const page = PAGES[id];
      return {
        ...page,
        id,
        group,
        badge,
        show,
        count,
        visible: isShown(show, count) || isCurrent(id, page.to, pathname),
      };
    });
}

/** Whether the person keeps a page in their sidebar, to leave out what only leads to it elsewhere. */
export function useKeepsPage(id: SidebarItemId) {
  const trpc = useTRPC();
  const { data } = useQuery(trpc.sidebar.get.queryOptions());
  return data?.items.some((item) => item.id === id && item.show !== 'never') ?? false;
}

export function useArrangeSidebar() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const queryKey = trpc.sidebar.get.queryKey();
  const refresh = () => {
    // Not while another change is on its way: its answer would flash the older arrangement.
    if (queryClient.isMutating({ mutationKey: trpc.sidebar.save.mutationKey() }) <= 1)
      return queryClient.invalidateQueries({ queryKey });
  };
  const save = useMutation(
    trpc.sidebar.save.mutationOptions({
      meta: { errorToast: "Couldn't save the sidebar", refreshFavorites: false },
      // One after the other, so the last change made is the one that stays.
      scope: { id: 'sidebar' },
      onSettled: refresh,
    }),
  );
  const reset = useMutation(
    trpc.sidebar.reset.mutationOptions({
      meta: { errorToast: "Couldn't reset the sidebar", refreshFavorites: false },
      scope: { id: 'sidebar' },
      onSettled: () => queryClient.invalidateQueries({ queryKey }),
    }),
  );
  const update = (change: (items: SidebarEntry[]) => SidebarEntry[]) => {
    const current = queryClient.getQueryData(queryKey);
    // While a reset is on its way this is still the old arrangement: saving it would undo the reset.
    if (!current || queryClient.isMutating({ mutationKey: trpc.sidebar.reset.mutationKey() }))
      return;
    const items = change(current.items);
    void queryClient.cancelQueries({ queryKey });
    queryClient.setQueryData(queryKey, { items, customized: true });
    save.mutate({ items });
  };
  return {
    setShow: (id: SidebarItemId, show: SidebarShow) =>
      update((items) => items.map((item) => (item.id === id ? { ...item, show } : item))),
    /** Puts a page where another one is; only pages of one group trade places. */
    move: (id: SidebarItemId, over: SidebarItemId) =>
      update((items) => {
        const from = items.findIndex((item) => item.id === id);
        const to = items.findIndex((item) => item.id === over);
        const next = [...items];
        next.splice(to, 0, ...next.splice(from, 1));
        return next;
      }),
    reset: () => reset.mutate(),
    /** Until the default has loaded; changes wait for it. */
    resetting: reset.isPending,
  };
}
