import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  ArrowRightLeft,
  List,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  SquarePen,
} from 'lucide-react';
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, Outlet, useLocation, useNavigate, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Kbd, KbdGroup } from '@/components/ui/kbd';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { AgentBar } from '../components/AgentBar';
import { AgentPanel } from '../components/AgentPanel';
import { BottomTabBar } from '../components/BottomTabBar';
import { FloatingMarkdownToolbar } from '../components/MarkdownToolbar';
import { CommandPalette, type PalettePage } from '../components/CommandPalette';
import { shortcutText } from '../components/ShortcutKeys';
import { agentPanel } from '../lib/agentPanel';
import { logout, signedOut, useSession } from '../lib/auth';
import { CreateInitiativeDialog } from '../components/CreateInitiativeDialog';
import { CreateIssueDialog } from '../components/CreateIssueDialog';
import { CreateProjectDialog } from '../components/CreateProjectDialog';
import { CreateTeamDialog } from '../components/CreateTeamDialog';
import { HelpMenu } from '../components/HelpMenu';
import { NavIcon } from '../components/NavIcon';
import { usePixelArt } from '../components/PixelSprite';
import { ShortcutsDialog } from '../components/ShortcutsDialog';
import { LightboxHost } from '../components/IssueImage';
import { RelationDialogHost } from '../components/IssueRelations';
import { TriageDialogHost } from '../components/Triage';
import { SidebarNavLink, SidebarTeamLink } from '../components/SidebarContextMenu';
import { SidebarFavorites } from '../components/SidebarFavorites';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { CustomizeSidebarDialog, SidebarMore, SidebarPages } from '../components/SidebarPages';
import { SidebarSection } from '../components/SidebarSection';
import { SidebarSky } from '../components/SidebarSky';
import { SettingsSidebar } from '../components/SettingsSidebar';
import { SupportDialog } from '../components/SupportDialog';
import { TabBar } from '../components/TabBar';
import { WorkspaceSwitcher } from '../components/WorkspaceSwitcher';
import { useAgentOffered, useSidebarPages } from '../lib/sidebar';
import { useTriageCounts } from '../lib/useTriageCounts';
import { TeamIndent } from '../components/TeamIcon';
import { isSettingsPath } from '../lib/settingsPages';
import { useTabs } from '../lib/tabs';
import { useTRPC } from '../lib/trpc';
import { SHORTCUTS } from '../lib/shortcuts';
import { digitOf, modKeyLabel, useShortcut } from '../lib/useShortcut';
import { useSidebarCollapsed } from '../lib/useSidebarCollapsed';
import { foldTeams } from '../lib/teamTree';
import {
  SIDEBAR_MAX_WIDTH,
  SIDEBAR_MIN_WIDTH,
  clampSidebarWidth,
  useSidebarWidth,
} from '../lib/useSidebarWidth';
import { workspaceKey } from '../lib/workspace';

/** Below this, releasing the resize handle collapses the sidebar instead of snapping it back open. */
const SIDEBAR_COLLAPSE_AT = 140;
const SIDEBAR_RESIZE_STEP = 16;

const FOLDED_TEAMS_KEY = workspaceKey('sidebar-teams-folded');

/**
 * Teams whose sub-teams are folded away in the sidebar, per browser (like the sections). Ids of
 * teams that are gone or no longer have sub-teams are dropped, so a team that gains one later
 * doesn't open folded.
 */
function useFoldedTeams(teams: { id: string; parentId: string | null }[] | undefined) {
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(FOLDED_TEAMS_KEY) ?? '[]') as string[]);
    } catch {
      return new Set();
    }
  });
  useEffect(() => {
    try {
      if (folded.size) localStorage.setItem(FOLDED_TEAMS_KEY, JSON.stringify([...folded]));
      else localStorage.removeItem(FOLDED_TEAMS_KEY);
    } catch {
      // Unavailable (private mode): teams just won't stay folded across reloads.
    }
  }, [folded]);
  useEffect(() => {
    if (!teams) return;
    const parents = new Set(teams.map((t) => t.parentId));
    setFolded((prev) =>
      [...prev].every((id) => parents.has(id))
        ? prev
        : new Set([...prev].filter((id) => parents.has(id))),
    );
  }, [teams]);
  const toggle = (id: string) =>
    setFolded((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  return [folded, toggle] as const;
}

/** Where "Back to app" leads: the page the current tab was on before it went into the settings. */
function useBeforeSettings() {
  const { tabs, activeId } = useTabs();
  const [paths] = useState(() => new Map<string, string>());
  useEffect(() => {
    for (const { id, path } of tabs) {
      // A tab being opened has no path yet.
      if (path && !isSettingsPath(path.split('?')[0]!)) paths.set(id, path);
    }
  }, [tabs, paths]);
  return paths.get(activeId) ?? '/';
}

export function Layout() {
  const trpc = useTRPC();
  const { data: teams } = useQuery(trpc.team.list.queryOptions());
  const [foldedTeams, toggleTeamFold] = useFoldedTeams(teams);
  const { teamKey } = useParams();
  const { pathname } = useLocation();
  const inSettings = isSettingsPath(pathname);
  const beforeSettings = useBeforeSettings();
  const currentTeamId = teams?.find((t) => t.key === teamKey)?.id;
  const teamRows = useMemo(
    () => foldTeams(teams ?? [], foldedTeams, currentTeamId),
    [teams, foldedTeams, currentTeamId],
  );
  const triage = useTriageCounts();
  const triageTeams = new Set(triage?.teamKeys);
  const [creating, setCreating] = useState(false);
  // The team a team row's "New issue" picked; otherwise the dialog defaults to the current team.
  const [createTeamKey, setCreateTeamKey] = useState<string>();
  const [creatingProject, setCreatingProject] = useState(false);
  const [creatingInitiative, setCreatingInitiative] = useState(false);
  const [creatingTeam, setCreatingTeam] = useState(false);
  const [customizing, setCustomizing] = useState(false);
  const [contacting, setContacting] = useState(false);
  const agentOffered = useAgentOffered();
  const agentInSidebar = !!useSidebarPages()?.some((page) => page.id === 'agent' && page.visible);
  const [paletteOpen, setPaletteOpen] = useState(false);
  // The page the palette opens on: "O then P" opens it listing projects.
  const [palettePage, setPalettePage] = useState<PalettePage>(null);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const pixel = usePixelArt();
  const [collapsed, setCollapsed] = useSidebarCollapsed();
  // Only meaningful while collapsed: the sidebar floats over the content on hover.
  const [peeking, setPeeking] = useState(false);
  const [width, setWidth] = useSidebarWidth();
  // The live width while the resize handle is held; null the rest of the time, so a drag doesn't
  // write to localStorage on every pointer move (only releasing it commits to `width`).
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const dragRef = useRef<{ startX: number; startWidth: number; raw: number } | null>(null);

  // Window-level listeners, not pointer capture: capture support for a custom drag handle is
  // inconsistent enough across browsers/trackpads that it's not worth trusting — a listener on
  // `window` gets every move/up regardless, no matter what's under the pointer meanwhile. Started
  // from either `pointerdown` or `mousedown` (whichever actually fires for a given browser/input
  // device), guarded so a click that fires both only starts one drag.
  const onResizeDown = useCallback(
    (e: { preventDefault: () => void; currentTarget: HTMLDivElement; clientX: number }) => {
      if (dragRef.current) return;
      // `preventDefault` stops text selection while dragging, but it also suppresses the browser's
      // default focus-on-click — so focus it back explicitly, or Tab/arrow-key resize breaks.
      e.preventDefault();
      e.currentTarget.focus();
      dragRef.current = { startX: e.clientX, startWidth: width, raw: width };
      setDragWidth(width);

      // `mousemove`/`mouseup` ride along too — belt and suspenders in case Pointer Events behave
      // oddly for some trackpad/browser combination; both event types carry `clientX`.
      const onMove = (ev: { clientX: number }) => {
        const drag = dragRef.current;
        if (!drag) return;
        const raw = drag.startWidth + (ev.clientX - drag.startX);
        drag.raw = raw;
        setDragWidth(clampSidebarWidth(raw));
      };
      // Below the threshold, collapse instead of snapping back open — "drag it closed".
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        const drag = dragRef.current;
        dragRef.current = null;
        setDragWidth(null);
        if (!drag) return;
        if (drag.raw < SIDEBAR_COLLAPSE_AT) {
          setCollapsed(true);
          setPeeking(false);
        } else {
          setWidth(clampSidebarWidth(drag.raw));
        }
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    },
    [width, setCollapsed, setWidth],
  );
  const onResizeKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setWidth((w) => clampSidebarWidth(w - SIDEBAR_RESIZE_STEP));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setWidth((w) => clampSidebarWidth(w + SIDEBAR_RESIZE_STEP));
      }
    },
    [setWidth],
  );

  const toggleSidebar = useCallback(() => {
    setCollapsed((c) => !c);
    setPeeking(false);
  }, [setCollapsed]);
  const openPalette = (page: PalettePage = null) => {
    setPalettePage(page);
    setPaletteOpen(true);
  };

  useShortcut(SHORTCUTS.newIssue, () => setCreating(true));
  useShortcut(SHORTCUTS.newProject, () => setCreatingProject(true));
  useShortcut(SHORTCUTS.shortcuts, () => setShortcutsOpen(true), { inFields: true });
  // Off while another dialog is up, so the palette never stacks on it.
  useShortcut(
    SHORTCUTS.palette,
    () => {
      setPalettePage(null);
      setPaletteOpen((open) => !open);
    },
    {
      inFields: true,
      overDialogs: true,
      // ⌘K on selected text in an editor makes it a link (`lib/markdown/keymap.ts`).
      when: (e) =>
        !(
          (e.target as HTMLElement | null)?.closest?.('[contenteditable="true"]') &&
          !(window.getSelection()?.isCollapsed ?? true)
        ),
      enabled:
        !creating &&
        !creatingProject &&
        !creatingInitiative &&
        !creatingTeam &&
        !customizing &&
        !contacting &&
        !shortcutsOpen,
    },
  );
  useShortcut(SHORTCUTS.search, () => openPalette());
  // Works from a text field; the panel isn't a dialog, so not over one.
  useShortcut(SHORTCUTS.agent, agentPanel.toggle, { inFields: true, enabled: agentOffered });
  useShortcut(SHORTCUTS.openIssue, () => openPalette('open-issue'));
  useShortcut(SHORTCUTS.openFavorite, () => openPalette('open-favorite'));
  useShortcut(SHORTCUTS.openProject, () => openPalette('open-project'));
  useShortcut(SHORTCUTS.openTeam, () => openPalette('open-team'));
  useShortcut(SHORTCUTS.openInitiative, () => openPalette('open-initiative'));
  useShortcut(SHORTCUTS.toggleSidebar, toggleSidebar, { inFields: true });

  useShortcut(SHORTCUTS.goInbox, () => navigate('/inbox'));
  useShortcut(SHORTCUTS.goTriage, () => navigate('/triage'));
  useShortcut(SHORTCUTS.goMyIssues, () => navigate('/my-issues'));
  useShortcut(SHORTCUTS.goAllIssues, () => navigate('/'));
  useShortcut(SHORTCUTS.goUpcoming, () => navigate('/upcoming'));
  useShortcut(SHORTCUTS.goProjects, () => navigate('/projects'));
  useShortcut(SHORTCUTS.goInitiatives, () => navigate('/initiatives'));
  useShortcut(SHORTCUTS.goSettings, () => navigate('/settings'));
  useShortcut(SHORTCUTS.goTrash, () => navigate('/trash'));
  // Ctrl+Shift+1…9: the sidebar's teams, in order (the rows shown, so folded ones don't count).
  useShortcut(SHORTCUTS.goToTeam, (e) => {
    const team = teamRows[(digitOf(e) ?? 0) - 1]?.team;
    if (team) navigate(`/team/${team.key}`);
  });
  useShortcut(SHORTCUTS.copyPageUrl, () =>
    navigator.clipboard.writeText(window.location.href).then(
      () => toast('Copied page URL'),
      () => toast.error("Couldn't copy the URL"),
    ),
  );
  useShortcut(SHORTCUTS.dismissToasts, () => toast.dismiss(), {
    inFields: true,
    overDialogs: true,
  });

  // ⌥⇧Q, only when sign-in is on (there is nothing to sign out of otherwise).
  const session = useSession();
  const signOut = useMutation({
    mutationFn: logout,
    onSuccess: () => signedOut(queryClient),
  });
  useShortcut(SHORTCUTS.logout, () => signOut.mutate(), { enabled: !!session?.authEnabled });

  // `skyActive` is for the floating (collapsed) sidebar, which draws its own sky, and only while
  // shown, so its canvas — a ResizeObserver plus a once-a-minute day/night redraw — doesn't run for
  // nothing. The pinned sidebar has none: the app frame's sky shows through it.
  const renderSidebarContent = (skyActive: boolean): ReactNode => (
    <>
      {pixel && skyActive && <SidebarSky key={String(inSettings)} />}
      {inSettings ? (
        <SettingsSidebar back={beforeSettings} actions={collapseButton} />
      ) : (
        renderAppSidebar()
      )}
      <div data-sidebar-footer className="mt-auto flex self-start">
        <HelpMenu
          onShowShortcuts={() => setShortcutsOpen(true)}
          onContactSupport={() => setContacting(true)}
          onLogOut={session?.authEnabled ? () => signOut.mutate() : undefined}
        />
      </div>
    </>
  );

  const collapseButton = (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={toggleSidebar}
          aria-label={collapsed ? 'Pin sidebar open' : 'Collapse sidebar'}
          className="text-muted-foreground"
        >
          {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="right">
        {collapsed ? 'Pin sidebar open' : 'Collapse sidebar'} ([)
      </TooltipContent>
    </Tooltip>
  );

  const renderAppSidebar = () => (
    <>
      <div className="flex h-7 items-center justify-between gap-1 px-2">
        <WorkspaceSwitcher />
        <div className="flex items-center gap-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-xs"
                onClick={() => setCreating(true)}
                aria-label="New issue"
                className="text-muted-foreground"
              >
                <SquarePen />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right">
              New issue ({shortcutText(SHORTCUTS.newIssue)})
            </TooltipContent>
          </Tooltip>
          {collapseButton}
        </div>
      </div>

      <Button
        variant="outline"
        onClick={() => openPalette()}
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

      <nav aria-label="Personal" className="flex flex-col gap-0.5">
        <SidebarPages group="personal" onCustomize={() => setCustomizing(true)} />
      </nav>

      {/* The sky keeps its sun, moon and clouds below here. */}
      {/* Scrolls when the pages, Favorites and Teams outgrow the sidebar. The negative margin + padding keep
          the box's clip edge where the aside's was, so Cartoon's current-row cloud (which sticks
          out of its row) isn't cropped; overflow-x is hidden or a scrolling y would make x scroll. */}
      <div
        data-sky-clear
        className="-mx-2 -my-1.5 flex min-h-0 flex-col gap-3 overflow-x-hidden overflow-y-auto px-2 py-1.5"
      >
        <SidebarSection id="workspace" title="Workspace">
          <SidebarPages group="workspace" onCustomize={() => setCustomizing(true)} />
          <SidebarMore onCustomize={() => setCustomizing(true)} />
        </SidebarSection>
        <SidebarFavorites />
        <SidebarSection
          id="teams"
          title="Teams"
          actions={
            <>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    asChild
                    variant="ghost"
                    size="icon-xs"
                    aria-label="All teams"
                    className="text-muted-foreground"
                  >
                    <Link to="/teams">
                      <List />
                    </Link>
                  </Button>
                </TooltipTrigger>
                <TooltipContent>All teams</TooltipContent>
              </Tooltip>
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
            </>
          }
        >
          {teamRows.map(({ team, hasChildren, holdsCurrent }) => (
            <Fragment key={team.id}>
              <SidebarTeamLink
                team={team}
                holdsCurrent={holdsCurrent}
                fold={
                  hasChildren
                    ? { open: !foldedTeams.has(team.id), toggle: () => toggleTeamFold(team.id) }
                    : undefined
                }
                onNewIssue={(key) => {
                  setCreateTeamKey(key);
                  setCreating(true);
                }}
              />
              {triageTeams.has(team.key) && (
                <SidebarNavLink to={`/team/${team.key}/triage`}>
                  <span className="flex items-center gap-2">
                    <TeamIndent depth={team.depth + 1} />
                    <NavIcon icon={ArrowRightLeft} pixel="triage" /> Triage
                  </span>
                  {!!triage?.byTeam[team.id] && (
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {triage.byTeam[team.id]}
                    </span>
                  )}
                </SidebarNavLink>
              )}
            </Fragment>
          ))}
        </SidebarSection>
      </div>
    </>
  );

  return (
    // `isolate` holds the Cartoon sky canvas behind everything in the frame. Below md there's no
    // frame (and no sidebar), so there's no sky either.
    <div
      data-app-frame
      className={`relative isolate flex h-full desk:gap-2 desk:bg-panel desk:p-2 ${
        dragWidth !== null ? 'cursor-col-resize select-none' : ''
      }`}
    >
      {pixel && (
        <SidebarSky
          key={`${collapsed ? 'collapsed' : 'pinned'} ${inSettings}`}
          clear="[data-sidebar='pinned'] [data-sky-clear]"
          scenery="[data-sidebar='pinned']"
          className="hidden desk:block"
        />
      )}
      {!collapsed && (
        <aside
          data-sidebar="pinned"
          style={{ width: dragWidth ?? width }}
          className="relative hidden shrink-0 flex-col gap-3 overflow-hidden bg-panel p-2 desk:flex"
        >
          {renderSidebarContent(false)}
        </aside>
      )}
      {!collapsed && (
        // A sibling of the aside, not a child of it: the aside is `overflow-hidden`, which would
        // clip a wide handle straddling its right edge. Spans the whole gap before the main panel
        // (not just the sidebar's own edge) because under Cartoon that gap sits right next to the
        // main panel's bold ink border/shadow, which visually reads as "the draggable edge" even
        // though it isn't — a handle only as wide as the gutter is easy to miss by a few px.
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize sidebar"
          aria-valuenow={Math.round(dragWidth ?? width)}
          aria-valuemin={SIDEBAR_MIN_WIDTH}
          aria-valuemax={SIDEBAR_MAX_WIDTH}
          tabIndex={0}
          onPointerDown={onResizeDown}
          onMouseDown={onResizeDown}
          onKeyDown={onResizeKeyDown}
          // +2 (not centered) because absolute positioning here ignores the frame's own 8px
          // padding, which the sidebar (an ordinary flex child) sits inside of — so this needs to
          // add that padding back to land on the sidebar's actual right edge.
          style={{ left: (dragWidth ?? width) + 2 }}
          className="group absolute inset-y-2 z-20 hidden w-4 cursor-col-resize touch-none desk:block"
        >
          <div className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-transparent group-hover:bg-border group-focus-visible:bg-primary" />
        </div>
      )}

      {collapsed && (
        <>
          {/* A dimming layer behind the floating sidebar. Clickable (like a dialog backdrop) so a
              tap dismisses it on touch, where there's no "move the mouse away" equivalent. */}
          <div
            aria-hidden
            onClick={() => setPeeking(false)}
            className={`absolute inset-0 z-10 hidden bg-scrim transition-opacity duration-300 ease-out desk:block ${
              peeking ? 'opacity-100' : 'pointer-events-none opacity-0'
            }`}
          />
          {/* `absolute` (not a flex item) so it takes no layout space — the content pane's left gap
              then matches the other three sides. Sized to just the empty gap itself, so the sidebar
              only opens once the pointer actually reaches it, not from inside the content. Hovering
              it floats the sidebar over the content; `onClick` is
              the touch/no-hover equivalent. The sidebar stays mounted as a child so leaving it for
              the strip (or vice versa) doesn't fire this element's onMouseLeave. */}
          <div
            className="absolute inset-y-2 left-0 z-20 hidden desk:block"
            style={{ width: 8 }}
            onMouseEnter={() => setPeeking(true)}
            onMouseLeave={() => setPeeking(false)}
            // Ignore clicks bubbled up from inside the (once peeking) aside — e.g. its own pin
            // button, which already sets peeking itself — and only react to the empty strip itself.
            onClick={(e) => {
              if (e.target === e.currentTarget) setPeeking(true);
            }}
          >
            {/* `inert` while not peeking so its links aren't keyboard-focusable/clickable while
                invisible — opacity/pointer-events alone don't remove an element from tab order. */}
            <aside
              data-sidebar="floating"
              inert={!peeking}
              className={`absolute inset-y-0 left-2 isolate z-30 flex w-56 flex-col gap-3 overflow-hidden rounded-lg border border-border bg-panel p-2 shadow-xl transition-[opacity,transform] duration-300 ease-out ${
                peeking ? 'translate-x-0 opacity-100' : '-translate-x-1 opacity-0'
              }`}
            >
              {renderSidebarContent(peeking)}
            </aside>
          </div>
        </>
      )}

      {/* `isolate` keeps the page's own z-indexes (sticky headers) in here, so none of them rises
          above the floating sidebar's dimming layer. */}
      <div data-main-panel className="flex min-w-0 flex-1 flex-col desk:isolate">
        <div className="hidden desk:contents">
          <TabBar
            sidebarCollapsed={collapsed}
            onExpandSidebar={() => {
              setCollapsed(false);
              setPeeking(false);
            }}
          />
        </div>
        {/* The card the page is on; the open tabs float above it, on the app frame. */}
        <div
          data-page-card
          className="flex min-h-0 min-w-0 flex-1 flex-col desk:overflow-hidden desk:rounded-lg desk:border desk:border-border desk:bg-background"
        >
          {/* The folder around the page (Cartoon draws a manila folder with a paper sheet inside;
            elsewhere it's a plain flex column). */}
          <div data-folder className="flex min-h-0 min-w-0 flex-1 flex-col">
            {/* Below md the floating BottomTabBar covers the bottom of the page; leave room for it. */}
            <main
              data-scroll-container
              className="min-w-0 flex-1 overflow-y-auto pb-[calc(5rem+env(safe-area-inset-bottom))] desk:pb-0"
            >
              <ErrorBoundary page={pathname}>
                <Outlet />
              </ErrorBoundary>
            </main>
          </div>
          {agentOffered && <AgentBar keep={agentInSidebar} />}
        </div>
      </div>

      <BottomTabBar
        onCreateIssue={() => setCreating(true)}
        onCustomize={() => setCustomizing(true)}
        onSearch={() => openPalette()}
        onContactSupport={() => setContacting(true)}
      />
      <FloatingMarkdownToolbar />

      <CommandPalette
        open={paletteOpen}
        initialPage={palettePage}
        onOpenChange={setPaletteOpen}
        onCreateIssue={() => setCreating(true)}
        onCreateProject={() => setCreatingProject(true)}
        onCreateInitiative={() => setCreatingInitiative(true)}
        onCreateTeam={() => setCreatingTeam(true)}
        onShowShortcuts={() => setShortcutsOpen(true)}
        onCustomizeSidebar={() => setCustomizing(true)}
        onContactSupport={() => setContacting(true)}
      />

      <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
      <RelationDialogHost />
      <LightboxHost />
      <TriageDialogHost />
      {agentOffered && <AgentPanel />}

      {creating && (
        <CreateIssueDialog
          defaultTeamKey={createTeamKey ?? teamKey}
          onClose={() => {
            setCreating(false);
            setCreateTeamKey(undefined);
          }}
        />
      )}
      {creatingProject && <CreateProjectDialog onClose={() => setCreatingProject(false)} />}
      {creatingInitiative && (
        <CreateInitiativeDialog onClose={() => setCreatingInitiative(false)} />
      )}
      {creatingTeam && <CreateTeamDialog onClose={() => setCreatingTeam(false)} />}
      {contacting && <SupportDialog onClose={() => setContacting(false)} />}
      {customizing && <CustomizeSidebarDialog onClose={() => setCustomizing(false)} />}
    </div>
  );
}
