import {
  ArrowRightLeft,
  CalendarDays,
  ChevronDown,
  ExternalLink,
  EyeOff,
  Link2,
  List,
  Plus,
  Settings,
  SlidersHorizontal,
  Star,
  StarOff,
} from 'lucide-react';
import { useRef, useState, type DragEvent, type ReactNode } from 'react';
import { Link, useMatch } from 'react-router';
import { cn } from 'cn';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { Button } from '@/components/ui/button';
import { useFavoriteToggle } from '../lib/favorites';
import { draggedIssue, isIssueDrag, readIssueDrag } from '../lib/issueDrag';
import { useMoveToTeam } from '../lib/useMoveToTeam';
import { useTabs } from '../lib/tabs';
import { toast } from '../lib/toast';
import { sidebarRowCls } from './SidebarSection';
import { TeamIcon, TeamIndent } from './TeamIcon';
import { appUrl } from '../lib/workspace';

/** Copies the page's absolute URL. */
export function copyLink(path: string) {
  navigator.clipboard.writeText(appUrl(path)).then(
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
  dropTarget = false,
  highlight = false,
  className,
}: {
  to: string;
  end?: boolean;
  /** `afterClose(fn)` runs `fn` once the menu has closed — for items that open a dialog. */
  menu: (afterClose: (fn: () => void) => void) => ReactNode;
  children: ReactNode;
  /** Something droppable is over the row: highlight it. */
  dropTarget?: boolean;
  /** Light the row up as the current page without being it (a folded team holding the page). */
  highlight?: boolean;
  className?: string;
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
          className={cn(
            sidebarRowCls({ isActive: isActive || highlight }),
            dropTarget && 'bg-raised text-foreground ring-1 ring-primary ring-inset',
            className,
          )}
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

/** A top-level sidebar page (Inbox, All issues, …): open in a new tab, copy link, hide it. */
export function SidebarNavLink({
  to,
  end,
  onHide,
  onCustomize,
  children,
}: {
  to: string;
  end?: boolean;
  /** For the pages a person arranges themselves (`SidebarPages`). */
  onHide?: () => void;
  onCustomize?: () => void;
  children: ReactNode;
}) {
  return (
    <SidebarMenuLink
      to={to}
      end={end}
      menu={(afterClose) => (
        <>
          <SidebarLinkItems path={to} />
          {onCustomize && (
            <>
              <ContextMenuSeparator />
              <ContextMenuItem onSelect={onHide}>
                <EyeOff /> Hide from sidebar
              </ContextMenuItem>
              <ContextMenuItem onSelect={() => afterClose(onCustomize)}>
                <SlidersHorizontal /> Customize sidebar…
              </ContextMenuItem>
            </>
          )}
        </>
      )}
    >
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
 * A team row, with the team menu: new issue in the team, favorite, its views, open in a new
 * tab, copy link, all teams. Not `end`: the team's week board lights it up too. An issue row
 * dropped on it moves the issue to the team (`lib/issueDrag.ts`). A team with sub-teams gets a
 * chevron at the row's end that folds them away (`fold`); it sits beside the link, not in it,
 * since a button can't nest inside a link, so hover and drops are handled by the wrapper around
 * both. `holdsCurrent`: folded, with the current page's team inside it.
 */
export function SidebarTeamLink({
  team,
  onNewIssue,
  fold,
  holdsCurrent = false,
}: {
  team: SidebarTeam;
  onNewIssue: (teamKey: string) => void;
  fold?: { open: boolean; toggle: () => void };
  holdsCurrent?: boolean;
}) {
  const path = `/team/${team.key}`;
  const moveToTeam = useMoveToTeam();
  const [over, setOver] = useState(false);
  // Its own team refuses the drop (no highlight, a "no" cursor).
  const accepts = (e: DragEvent) => isIssueDrag(e) && draggedIssue()?.teamId !== team.id;
  return (
    <div
      className="group/team relative"
      onDragOver={(e) => {
        if (!accepts(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        setOver(true);
      }}
      onDragLeave={(e) => {
        // Leaving for one of the row's own children (the chevron) isn't leaving the row.
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(e) => {
        setOver(false);
        const issue = readIssueDrag(e);
        if (!issue || issue.teamId === team.id) return;
        e.preventDefault();
        moveToTeam(issue, team.id);
      }}
    >
      <SidebarMenuLink
        to={path}
        // The row stays lit while the pointer is on the chevron, which is outside the link.
        className={cn(fold && 'pr-7 group-hover/team:bg-raised group-hover/team:text-foreground')}
        dropTarget={over}
        highlight={holdsCurrent}
        menu={(afterClose) => (
          <TeamMenuItems team={team} onNewIssue={() => afterClose(() => onNewIssue(team.key))} />
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          <TeamIndent depth={team.depth} />
          <TeamIcon icon={team.icon} teamKey={team.key} className="size-3.5 text-[9px]" />
          <span className="truncate">{team.name}</span>
        </span>
      </SidebarMenuLink>
      {fold && (
        <Button
          variant="ghost"
          size="icon-xs"
          aria-expanded={fold.open}
          aria-label={fold.open ? `Fold ${team.name}'s sub-teams` : `Show ${team.name}'s sub-teams`}
          onClick={fold.toggle}
          // Shown on hover like the section actions, and always while folded (teams are hidden).
          className={cn(
            'absolute top-1 right-1 size-5 text-muted-foreground hover:bg-transparent hover:text-foreground aria-expanded:bg-transparent aria-expanded:text-muted-foreground aria-expanded:hover:text-foreground dark:hover:bg-transparent',
            fold.open &&
              'opacity-0 group-hover/team:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100',
          )}
        >
          <ChevronDown className={cn('size-3 transition-transform', !fold.open && '-rotate-90')} />
        </Button>
      )}
    </div>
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
      <ContextMenuItem asChild>
        <Link to={`${path}/triage`}>
          <ArrowRightLeft /> Triage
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
