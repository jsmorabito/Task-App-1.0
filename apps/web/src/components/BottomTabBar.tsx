import { useQuery } from '@tanstack/react-query';
import { cn } from 'cn';
import {
  CalendarDays,
  ChevronsUpDown,
  FolderKanban,
  Inbox,
  Plus,
  Search,
  Settings,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useTRPC } from '../lib/trpc';

type Tab = { to: string; label: string; icon: LucideIcon; match: (pathname: string) => boolean };

// `/team/:key` is a team's issue list and `/team/:key/week` its board, so the team routes light
// up Issues or Week rather than a tab of their own (teams live in the Menu).
const TABS: Tab[] = [
  {
    to: '/',
    label: 'Issues',
    icon: Inbox,
    match: (p) => p === '/' || p.startsWith('/issue/') || /^\/team\/[^/]+$/.test(p),
  },
  {
    to: '/week',
    label: 'Week',
    icon: CalendarDays,
    match: (p) => p === '/week' || /^\/team\/[^/]+\/week$/.test(p),
  },
  {
    to: '/projects',
    label: 'Projects',
    icon: FolderKanban,
    match: (p) => p === '/projects' || p.startsWith('/project/'),
  },
];

// Input types that don't bring up the on-screen keyboard, so focusing them keeps the bar.
const NON_TEXT_INPUT_TYPES = new Set([
  'checkbox',
  'radio',
  'range',
  'color',
  'button',
  'submit',
  'reset',
  'file',
  'date',
  'time',
  'datetime-local',
  'month',
  'week',
]);

function isTextEntry(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable || el.tagName === 'TEXTAREA') return true;
  return el instanceof HTMLInputElement && !NON_TEXT_INPUT_TYPES.has(el.type);
}

/** The web has no "keyboard shown" event; focus in a text field stands in for it. */
function useKeyboardVisible() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const onFocusIn = (e: FocusEvent) => isTextEntry(e.target) && setVisible(true);
    const onFocusOut = (e: FocusEvent) => isTextEntry(e.target) && setVisible(false);
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    return () => {
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
    };
  }, []);
  return visible;
}

const linkCls =
  "relative flex h-11 flex-1 items-center justify-center rounded-full text-muted-foreground outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-ring data-active:bg-primary/15 data-active:text-primary [&_svg:not([class*='size-'])]:size-[22px]";

/**
 * Phone navigation, after Trainer's: a floating, icon-only pill at the bottom of the screen, in
 * place of the sidebar and the browser-style tab strip (both hidden below `md`, see Layout). The
 * trailing Menu holds what the sidebar has beyond the three primary tabs; while one of its
 * destinations is current, the toggle shows that destination's icon with a small chevron badge.
 */
export function BottomTabBar({
  onCreateIssue,
  onSearch,
}: {
  onCreateIssue: () => void;
  onSearch: () => void;
}) {
  const trpc = useTRPC();
  const { data: teams } = useQuery(trpc.team.list.queryOptions());
  const { pathname } = useLocation();
  const keyboardVisible = useKeyboardVisible();

  // The issue page is a pushed screen with its own back button and a floating comment composer
  // in this spot (`IssuePhoneView`), like Linear's.
  if (pathname.startsWith('/issue/')) return null;

  const settingsActive = pathname === '/settings';
  const ToggleIcon = settingsActive ? Settings : ChevronsUpDown;

  return (
    <nav
      aria-label="Primary"
      className={cn(
        'fixed inset-x-4 bottom-[calc(0.5rem+env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-[420px] items-center gap-1 rounded-full border border-border bg-background/60 p-1.5 shadow-lg backdrop-blur-xl backdrop-saturate-150 transition-[translate,opacity] duration-200 md:hidden print:hidden',
        keyboardVisible && 'pointer-events-none translate-y-[calc(100%+1rem)] opacity-0',
      )}
    >
      {TABS.slice(0, 2).map((tab) => (
        <TabLink key={tab.to} tab={tab} active={tab.match(pathname)} />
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
            data-active={settingsActive || undefined}
            aria-label={settingsActive ? 'Menu, Settings' : 'Menu'}
          >
            <ToggleIcon size={22} />
            {settingsActive && (
              <ChevronsUpDown
                size={11}
                aria-hidden
                className="absolute right-2 bottom-1.5 size-[13px] rounded-full bg-background p-px ring-2 ring-background"
              />
            )}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="end" sideOffset={10} className="min-w-48">
          <DropdownMenuItem onSelect={onSearch}>
            <Search /> Search
          </DropdownMenuItem>
          {teams && teams.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Teams</DropdownMenuLabel>
              {teams.map((team) => (
                <DropdownMenuItem key={team.id} asChild>
                  <Link to={`/team/${team.key}`}>
                    <Users /> <span className="flex-1">{team.name}</span>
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
        </DropdownMenuContent>
      </DropdownMenu>
    </nav>
  );
}

function TabLink({ tab, active }: { tab: Tab; active: boolean }) {
  const Icon = tab.icon;
  return (
    <Link
      to={tab.to}
      data-active={active || undefined}
      aria-current={active ? 'page' : undefined}
      aria-label={tab.label}
      className={linkCls}
    >
      <Icon size={22} />
    </Link>
  );
}
