import {
  CalendarDays,
  ExternalLink,
  Link2,
  List,
  Plus,
  Settings,
  Star,
  StarOff,
} from 'lucide-react';
import { useRef, type ReactNode } from 'react';
import { Link, useMatch } from 'react-router';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { useFavoriteToggle } from '../lib/favorites';
import { useTabs } from '../lib/tabs';
import { toast } from '../lib/toast';
import { sidebarRowCls } from './SidebarSection';
import { TeamIcon, TeamIndent } from './TeamIcon';

/** Copies the page's absolute URL. */
export function copyLink(path: string) {
  navigator.clipboard.writeText(new URL(path, window.location.origin).href).then(
    () => toast('Copied link'),
    () => toast.error("Couldn't copy link"),
  );
}

/** The items every sidebar row's menu ends with: open in a new (app) tab, copy its URL. */
export function SidebarLinkItems({ path }: { path: string }) {
  const { openTab } = useTabs();
  return (
    <>
      <ContextMenuItem onSelect={() => openTab(path)}>
        <ExternalLink /> Open in new tab
      </ContextMenuItem>
      <ContextMenuItem onSelect={() => copyLink(path)}>
        <Link2 /> Copy link
      </ContextMenuItem>
    </>
  );
}

/**
 * A sidebar row that is a link with a right-click menu. Not a `NavLink`: `ContextMenuTrigger
 * asChild` merges class names as strings and would stringify NavLink's function, so the active
 * state comes from `useMatch` here.
 */
function SidebarMenuLink({
  to,
  end = false,
  menu,
  children,
}: {
  to: string;
  end?: boolean;
  /** `afterClose(fn)` runs `fn` once the menu has closed — for items that open a dialog. */
  menu: (afterClose: (fn: () => void) => void) => ReactNode;
  children: ReactNode;
}) {
  const isActive = !!useMatch({ path: to, end });
  // A dialog opened from an item waits for the menu's `onCloseAutoFocus`: the menu's focus return
  // would otherwise pull focus straight back out of it.
  const pending = useRef<(() => void) | null>(null);
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <Link
          to={to}
          aria-current={isActive ? 'page' : undefined}
          className={sidebarRowCls({ isActive })}
        >
          {children}
        </Link>
      </ContextMenuTrigger>
      <ContextMenuContent
        onCloseAutoFocus={(e) => {
          const fn = pending.current;
          pending.current = null;
          if (fn) {
            e.preventDefault();
            fn();
          }
        }}
      >
        {menu((fn) => (pending.current = fn))}
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** A top-level sidebar page (Inbox, All issues, …): open in a new tab, copy link. */
export function SidebarNavLink({
  to,
  end,
  children,
}: {
  to: string;
  end?: boolean;
  children: ReactNode;
}) {
  return (
    <SidebarMenuLink to={to} end={end} menu={() => <SidebarLinkItems path={to} />}>
      {children}
    </SidebarMenuLink>
  );
}

type SidebarTeam = {
  id: string;
  key: string;
  name: string;
  icon: string | null;
  depth: number;
};

/**
 * A team row, with Linear's team menu: new issue in the team, favorite, its views, open in a new
 * tab, copy link, all teams. Not `end`: the team's week board lights it up too.
 */
export function SidebarTeamLink({
  team,
  onNewIssue,
}: {
  team: SidebarTeam;
  onNewIssue: (teamKey: string) => void;
}) {
  const path = `/team/${team.key}`;
  return (
    <SidebarMenuLink
      to={path}
      menu={(afterClose) => (
        <TeamMenuItems team={team} onNewIssue={() => afterClose(() => onNewIssue(team.key))} />
      )}
    >
      <span className="flex min-w-0 items-center gap-2">
        <TeamIndent depth={team.depth} />
        <TeamIcon icon={team.icon} teamKey={team.key} className="size-3.5 text-[9px]" />
        <span className="truncate">{team.name}</span>
      </span>
      <span className="font-mono text-xs text-muted-foreground">{team.key}</span>
    </SidebarMenuLink>
  );
}

function TeamMenuItems({ team, onNewIssue }: { team: SidebarTeam; onNewIssue: () => void }) {
  const favorite = useFavoriteToggle('team', team.id);
  const { openTab } = useTabs();
  const path = `/team/${team.key}`;
  return (
    <>
      <ContextMenuItem onSelect={onNewIssue}>
        <Plus /> New issue
      </ContextMenuItem>
      <ContextMenuItem onSelect={favorite.toggle}>
        {favorite.favorited ? <StarOff /> : <Star />} {favorite.label}
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem asChild>
        <Link to={path}>
          <List /> Issues
        </Link>
      </ContextMenuItem>
      <ContextMenuItem asChild>
        <Link to={`${path}/week`}>
          <CalendarDays /> Week board
        </Link>
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem onSelect={() => openTab(path)}>
        <ExternalLink /> Open in new tab
      </ContextMenuItem>
      <ContextMenuItem onSelect={() => copyLink(path)}>
        <Link2 /> Copy link
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem asChild>
        <Link to={`${path}/settings`}>
          <Settings /> Team settings
        </Link>
      </ContextMenuItem>
    </>
  );
}
