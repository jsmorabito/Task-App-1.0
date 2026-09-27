import { useQuery } from '@tanstack/react-query';
import {
  Box,
  Copy,
  Inbox,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useCallback, useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Kbd, KbdGroup } from '@/components/ui/kbd';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { BottomTabBar } from '../components/BottomTabBar';
import { CommandPalette } from '../components/CommandPalette';
import { CreateIssueDialog } from '../components/CreateIssueDialog';
import { CreateProjectDialog } from '../components/CreateProjectDialog';
import { CreateTeamDialog } from '../components/CreateTeamDialog';
import { PixelSprite, usePixelArt } from '../components/PixelSprite';
import { ShortcutsDialog } from '../components/ShortcutsDialog';
import { SidebarSky } from '../components/SidebarSky';
import { TabBar } from '../components/TabBar';
import { TeamIcon } from '../components/TeamIcon';
import { NAV_SPRITES, type NavIconName } from '../lib/pixelArt';
import { useInboxUnreadCount } from '../lib/useInboxUnreadCount';
import { useTRPC } from '../lib/trpc';
import { useHotkey } from '../lib/useHotkey';
import { modKeyLabel, useModHotkey } from '../lib/useModHotkey';

const SIDEBAR_COLLAPSED_KEY = 'sidebar-collapsed';

const navCls =
  (collapsed: boolean) =>
  ({ isActive }: { isActive: boolean }) =>
    `flex h-7 items-center rounded-md text-sm ${collapsed ? 'justify-center' : 'justify-between gap-2 px-2'} ${
      isActive
        ? 'bg-raised text-foreground'
        : 'text-muted-foreground hover:bg-raised hover:text-foreground'
    }`;

/** A sidebar nav row; collapses to a centered icon with a tooltip carrying the label. */
function SidebarLink({
  to,
  end,
  icon,
  label,
  collapsed,
  trailing,
}: {
  to: string;
  end?: boolean;
  icon: ReactNode;
  label: string;
  collapsed: boolean;
  trailing?: ReactNode;
}) {
  const link = (
    <NavLink to={to} end={end} className={navCls(collapsed)}>
      <span className="flex min-w-0 items-center gap-2">
        {icon}
        {!collapsed && <span className="truncate">{label}</span>}
      </span>
      {!collapsed && trailing}
    </NavLink>
  );
  if (!collapsed) return link;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{link}</TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  );
}

/** A sidebar icon: lucide normally, pixel art under the Humongous theme. */
function NavIcon({ icon: Icon, pixel }: { icon: LucideIcon; pixel: NavIconName }) {
  return usePixelArt() ? <PixelSprite sprite={NAV_SPRITES[pixel]} /> : <Icon size={13} />;
}

export function Layout() {
  const trpc = useTRPC();
  const { data: teams } = useQuery(trpc.team.list.queryOptions());
  const { teamKey } = useParams();
  const unread = useInboxUnreadCount();
  const [creating, setCreating] = useState(false);
  const [creatingProject, setCreatingProject] = useState(false);
  const [creatingTeam, setCreatingTeam] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const pixel = usePixelArt();
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      if (collapsed) localStorage.setItem(SIDEBAR_COLLAPSED_KEY, '1');
      else localStorage.removeItem(SIDEBAR_COLLAPSED_KEY);
    } catch {
      // localStorage may be unavailable (private mode); collapse state just won't persist.
    }
  }, [collapsed]);

  useHotkey(
    'c',
    useCallback(() => setCreating(true), []),
  );
  useHotkey(
    '?',
    useCallback(() => setShortcutsOpen(true), []),
  );
  // Off while another dialog is up, so the palette never stacks on it.
  useModHotkey(
    'k',
    useCallback(() => setPaletteOpen((open) => !open), []),
    !creating && !creatingProject && !creatingTeam && !shortcutsOpen,
  );
  useModHotkey(
    '\\',
    useCallback(() => setCollapsed((c) => !c), []),
  );

  return (
    <div className="flex h-full">
      {/* `relative isolate` holds the Humongous sky canvas behind the content. */}
      <aside
        data-sidebar
        className={`relative isolate hidden shrink-0 flex-col gap-3 overflow-hidden border-r border-border bg-panel p-2 transition-[width] duration-150 ease-in-out md:flex ${
          collapsed ? 'w-12' : 'w-56'
        }`}
      >
        {pixel && <SidebarSky />}
        <div
          className={`flex h-7 items-center ${collapsed ? 'justify-center' : 'justify-between'} px-2`}
        >
          {!collapsed && (
            <span className="flex items-center gap-2 font-semibold tracking-tight">
              <img src="/logo.svg" alt="" className="size-5 rounded-[5px]" />
              Tasks
            </span>
          )}
          <div className="flex items-center gap-1">
            {!collapsed && (
              <Button size="xs" onClick={() => setCreating(true)} title="New issue (C)">
                <Plus /> New
              </Button>
            )}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  onClick={() => setCollapsed((c) => !c)}
                  aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                  className="text-muted-foreground"
                >
                  {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="right">
                {collapsed ? 'Expand' : 'Collapse'} sidebar ({modKeyLabel()}\)
              </TooltipContent>
            </Tooltip>
          </div>
        </div>

        {collapsed && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                size="icon-xs"
                onClick={() => setCreating(true)}
                aria-label="New issue"
                className="self-center"
              >
                <Plus />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right">New issue (C)</TooltipContent>
          </Tooltip>
        )}

        {collapsed ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="outline"
                size="icon-xs"
                onClick={() => setPaletteOpen(true)}
                aria-label="Search"
                className="self-center text-muted-foreground hover:text-foreground"
              >
                <Search />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right">Search ({modKeyLabel()} K)</TooltipContent>
          </Tooltip>
        ) : (
          <Button
            variant="outline"
            onClick={() => setPaletteOpen(true)}
            className="justify-between text-muted-foreground hover:text-foreground"
          >
            <span className="flex items-center gap-2">
              <Search /> Search
            </span>
            <KbdGroup>
              <Kbd>{modKeyLabel()}</Kbd>
              <Kbd>K</Kbd>
            </KbdGroup>
          </Button>
        )}

        <nav className="flex flex-col gap-0.5">
          <SidebarLink
            to="/inbox"
            icon={<NavIcon icon={Inbox} pixel="inbox" />}
            label="Inbox"
            collapsed={collapsed}
            trailing={
              !!unread && (
                <span className="text-xs text-muted-foreground tabular-nums">{unread}</span>
              )
            }
          />
          <SidebarLink
            to="/"
            end
            icon={<NavIcon icon={Copy} pixel="issues" />}
            label="All issues"
            collapsed={collapsed}
          />
          <SidebarLink
            to="/projects"
            icon={<NavIcon icon={Box} pixel="projects" />}
            label="Projects"
            collapsed={collapsed}
          />
        </nav>

        {/* The sky keeps its sun, moon and clouds below here. */}
        <div data-sky-clear>
          {!collapsed && (
            <div className="flex h-7 items-center justify-between pr-0.5 pl-2">
              <Link
                to="/teams"
                className="text-xs font-medium text-muted-foreground hover:text-foreground"
              >
                Teams
              </Link>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    onClick={() => setCreatingTeam(true)}
                    aria-label="New team"
                    className="text-muted-foreground"
                  >
                    <Plus />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>New team</TooltipContent>
              </Tooltip>
            </div>
          )}
          <nav className="flex flex-col gap-0.5">
            {teams?.map((team) => (
              <SidebarLink
                key={team.id}
                to={`/team/${team.key}`}
                icon={
                  <TeamIcon icon={team.icon} teamKey={team.key} className="size-3.5 text-[9px]" />
                }
                label={team.name}
                collapsed={collapsed}
                trailing={
                  <span className="font-mono text-xs text-muted-foreground">{team.key}</span>
                }
              />
            ))}
          </nav>
        </div>

        <div data-sidebar-footer className="mt-auto flex flex-col gap-3">
          <SidebarLink
            to="/settings"
            icon={<NavIcon icon={Settings} pixel="settings" />}
            label="Settings"
            collapsed={collapsed}
          />
          {!collapsed && (
            <div className="px-2 text-xs text-muted-foreground">
              Press <Kbd>?</Kbd> for shortcuts
            </div>
          )}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="hidden md:contents">
          <TabBar />
        </div>
        {/* Below md the floating BottomTabBar covers the bottom of the page; leave room for it. */}
        <main
          data-scroll-container
          className="min-w-0 flex-1 overflow-y-auto pb-[calc(5rem+env(safe-area-inset-bottom))] md:pb-0"
        >
          <Outlet />
        </main>
      </div>

      <BottomTabBar onCreateIssue={() => setCreating(true)} onSearch={() => setPaletteOpen(true)} />

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        onCreateIssue={() => setCreating(true)}
        onCreateProject={() => setCreatingProject(true)}
        onCreateTeam={() => setCreatingTeam(true)}
        onShowShortcuts={() => setShortcutsOpen(true)}
      />

      <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />

      {creating && (
        <CreateIssueDialog defaultTeamKey={teamKey} onClose={() => setCreating(false)} />
      )}
      {creatingProject && <CreateProjectDialog onClose={() => setCreatingProject(false)} />}
      {creatingTeam && <CreateTeamDialog onClose={() => setCreatingTeam(false)} />}
    </div>
  );
}
