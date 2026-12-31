import { RELEASES_URL } from '@task-app/shared/support';
import { useQuery } from '@tanstack/react-query';
import { cn } from 'cn';
import {
  Box,
  CalendarDays,
  ChevronsUpDown,
  Focus,
  Ellipsis,
  Copy,
  ListChecks,
  Inbox,
  LifeBuoy,
  Plus,
  ScrollText,
  Search,
  Settings,
  SlidersHorizontal,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { useRef } from 'react';
import { Link, useLocation } from 'react-router';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useSidebarPages } from '../lib/sidebar';
import { useTRPC } from '../lib/trpc';
import { PageMenuItems } from './SidebarPages';
import { TeamIcon, TeamIndent } from './TeamIcon';
import { useFocusedTextField } from '../lib/useFocusedTextField';
import { useInboxUnreadCount } from '../lib/useInboxUnreadCount';
import { WorkspaceMenuItems } from './WorkspaceSwitcher';

type Tab = { to: string; label: string; icon: LucideIcon; match: (pathname: string) => boolean };

// All issues opens on the list; the list and the week board are one tab (the header's List / Week
// switch moves between them), so `/week` and a team's routes light it up too. Upcoming is likewise
// one tab for its List / Week / Month. Teams live in the Menu.
const TABS: Tab[] = [
  {
    to: '/inbox',
    label: 'Inbox',
    icon: Inbox,
    match: (p) => p === '/inbox',
  },
  {
    to: '/',
    label: 'All issues',
    icon: Copy,
    match: (p) => p === '/' || p === '/week' || /^\/team\/[^/]+(\/week)?$/.test(p),
  },
  {
    to: '/upcoming',
    label: 'Upcoming',
    icon: CalendarDays,
    match: (p) => p === '/upcoming' || p.startsWith('/upcoming/'),
  },
  {
    to: '/projects',
    label: 'Projects',
    icon: Box,
    match: (p) => p === '/projects' || p === '/projects/next' || p.startsWith('/project/'),
  },
];

const linkCls =
  "relative flex h-11 flex-1 items-center justify-center rounded-full text-muted-foreground outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-ring data-active:bg-primary/15 data-active:text-primary [&_svg:not([class*='size-'])]:size-[22px]";

/**
 * Phone navigation: a floating, icon-only pill at the bottom of the screen, in
 * place of the sidebar and the browser-style tab strip (both hidden below `md`, see Layout). The
 * tabs are Inbox, All issues (list first; its header switches to the week board), New issue,
 * Upcoming and Projects. The trailing Menu holds what the sidebar has beyond them; while one of its
 * destinations is current, the toggle shows that destination's icon with a small chevron badge.
 */
export function BottomTabBar({
  onCreateIssue,
  onCustomize,
  onSearch,
  onContactSupport,
}: {
  onCreateIssue: () => void;
  onCustomize: () => void;
  onSearch: () => void;
  onContactSupport: () => void;
}) {
  const trpc = useTRPC();
  const { data: teams } = useQuery(trpc.team.list.queryOptions());
  const { pathname } = useLocation();
  const keyboardVisible = useFocusedTextField() !== null;
  const unread = useInboxUnreadCount();
  const afterClose = useRef<(() => void) | null>(null);
  // What the tabs don't cover.
  const menuPages = (useSidebarPages() ?? []).filter(
    (page) => !TABS.some((tab) => tab.to === page.to),
  );

  // The issue page is a pushed screen with its own back button and a floating comment composer
  // in this spot (`IssuePhoneView`).
  if (pathname.startsWith('/issue/')) return null;

  // Menu destinations that light the toggle up and lend it their icon.
  const menu = {
    '/settings': ['Settings', Settings],
    '/teams': ['Teams', Users],
    '/checklist': ['Checklist', ListChecks],
    '/my-issues': ['Issues', Focus],
  } as const;
  const section = `/${pathname.split('/')[1]}`;
  const [menuActive, ToggleIcon] =
    section in menu ? menu[section as keyof typeof menu] : [null, ChevronsUpDown];

  return (
    <nav
      aria-label="Primary"
      className={cn(
        'fixed inset-x-4 bottom-[calc(0.5rem+env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-[420px] items-center gap-1 rounded-full border border-border bg-background/60 p-1.5 shadow-lg backdrop-blur-xl backdrop-saturate-150 transition-[translate,opacity] duration-200 desk:hidden print:hidden',
        keyboardVisible && 'pointer-events-none translate-y-[calc(100%+1rem)] opacity-0',
      )}
    >
      {TABS.slice(0, 2).map((tab) => (
        <TabLink
          key={tab.to}
          tab={tab}
          active={tab.match(pathname)}
          badge={tab.to === '/inbox' && unread > 0}
        />
      ))}
      <Button variant="ghost" onClick={onCreateIssue} className={linkCls} aria-label="New issue">
        <Plus size={22} />
      </Button>
      {TABS.slice(2).map((tab) => (
        <TabLink key={tab.to} tab={tab} active={tab.match(pathname)} />
      ))}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            className={linkCls}
            data-active={!!menuActive || undefined}
            aria-label={menuActive ? `Menu, ${menuActive}` : 'Menu'}
          >
            <ToggleIcon size={22} />
            {menuActive && (
              <ChevronsUpDown
                size={11}
                aria-hidden
                className="absolute right-2 bottom-1.5 size-[13px] rounded-full bg-background p-px ring-2 ring-background"
              />
            )}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          side="top"
          align="end"
          sideOffset={10}
          className="min-w-48"
          onCloseAutoFocus={(e) => {
            // The dialog opens once the menu has closed: its focus return would otherwise dismiss it.
            const next = afterClose.current;
            afterClose.current = null;
            if (!next) return;
            e.preventDefault();
            next();
          }}
        >
          <WorkspaceMenuItems />
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={onSearch}>
            <Search /> Search
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <PageMenuItems pages={menuPages.filter((page) => page.visible)} />
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <Ellipsis /> More
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <PageMenuItems pages={menuPages.filter((page) => !page.visible)} />
              <DropdownMenuItem onSelect={() => (afterClose.current = onCustomize)}>
                <SlidersHorizontal /> Customize…
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuItem asChild>
            <Link to="/teams">
              <Users /> All teams
            </Link>
          </DropdownMenuItem>
          {teams && teams.length > 0 && (
            <>
              <DropdownMenuLabel>Teams</DropdownMenuLabel>
              {teams.map((team) => (
                <DropdownMenuItem key={team.id} asChild>
                  <Link to={`/team/${team.key}`}>
                    <TeamIndent depth={team.depth} />
                    <TeamIcon icon={team.icon} teamKey={team.key} className="size-4 text-[10px]" />
                    <span className="flex-1">{team.name}</span>
                    <span className="font-mono text-xs text-muted-foreground">{team.key}</span>
                  </Link>
                </DropdownMenuItem>
              ))}
            </>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild>
            <Link to="/settings">
              <Settings /> Settings
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => (afterClose.current = onContactSupport)}>
            <LifeBuoy /> Contact support…
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <a href={RELEASES_URL} target="_blank" rel="noreferrer">
              <ScrollText /> Changelog
            </a>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </nav>
  );
}

function TabLink({ tab, active, badge }: { tab: Tab; active: boolean; badge?: boolean }) {
  const Icon = tab.icon;
  return (
    <Link
      to={tab.to}
      data-active={active || undefined}
      aria-current={active ? 'page' : undefined}
      aria-label={badge ? `${tab.label}, unread` : tab.label}
      className={linkCls}
    >
      <Icon size={22} />
      {badge && (
        <span
          aria-hidden
          className="absolute top-2 right-[calc(50%-15px)] size-2 rounded-full bg-primary ring-2 ring-background"
        />
      )}
    </Link>
  );
}
