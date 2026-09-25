import { useQuery } from '@tanstack/react-query';
import { Box, Copy, Inbox, Plus, Search, Settings } from 'lucide-react';
import { useCallback, useState } from 'react';
import { Link, NavLink, Outlet, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Kbd, KbdGroup } from '@/components/ui/kbd';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { BottomTabBar } from '../components/BottomTabBar';
import { CommandPalette } from '../components/CommandPalette';
import { CreateIssueDialog } from '../components/CreateIssueDialog';
import { CreateProjectDialog } from '../components/CreateProjectDialog';
import { CreateTeamDialog } from '../components/CreateTeamDialog';
import { ShortcutsDialog } from '../components/ShortcutsDialog';
import { TabBar } from '../components/TabBar';
import { TeamIcon } from '../components/TeamIcon';
import { useInboxUnreadCount } from '../lib/useInboxUnreadCount';
import { useTRPC } from '../lib/trpc';
import { useHotkey } from '../lib/useHotkey';
import { modKeyLabel, useModHotkey } from '../lib/useModHotkey';

const navCls = ({ isActive }: { isActive: boolean }) =>
  `flex h-7 items-center justify-between gap-2 rounded-md px-2 text-sm ${
    isActive
      ? 'bg-raised text-foreground'
      : 'text-muted-foreground hover:bg-raised hover:text-foreground'
  }`;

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

  return (
    <div className="flex h-full">
      <aside className="hidden w-56 shrink-0 flex-col gap-3 border-r border-border bg-panel p-2 md:flex">
        <div className="flex h-7 items-center justify-between px-2">
          <span className="flex items-center gap-2 font-semibold tracking-tight">
            <img src="/logo.svg" alt="" className="size-5 rounded-[5px]" />
            Tasks
          </span>
          <Button size="xs" onClick={() => setCreating(true)} title="New issue (C)">
            <Plus /> New
          </Button>
        </div>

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

        <nav className="flex flex-col gap-0.5">
          <NavLink to="/inbox" className={navCls}>
            <span className="flex items-center gap-2">
              <Inbox size={13} /> Inbox
            </span>
            {!!unread && (
              <span className="text-xs text-muted-foreground tabular-nums">{unread}</span>
            )}
          </NavLink>
          <NavLink to="/" end className={navCls}>
            <span className="flex items-center gap-2">
              <Copy size={13} /> All issues
            </span>
          </NavLink>
          <NavLink to="/projects" className={navCls}>
            <span className="flex items-center gap-2">
              <Box size={13} /> Projects
            </span>
          </NavLink>
        </nav>

        <div>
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
          <nav className="flex flex-col gap-0.5">
            {teams?.map((team) => (
              <NavLink key={team.id} to={`/team/${team.key}`} className={navCls}>
                <span className="flex min-w-0 items-center gap-2">
                  <TeamIcon icon={team.icon} teamKey={team.key} className="size-3.5 text-[9px]" />
                  <span className="truncate">{team.name}</span>
                </span>
                <span className="font-mono text-xs text-muted-foreground">{team.key}</span>
              </NavLink>
            ))}
          </nav>
        </div>

        <div className="mt-auto flex flex-col gap-3">
          <NavLink to="/settings" className={navCls}>
            <span className="flex items-center gap-2">
              <Settings size={13} /> Settings
            </span>
          </NavLink>
          <div className="px-2 text-xs text-muted-foreground">
            Press <Kbd>?</Kbd> for shortcuts
          </div>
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
