import { useQuery } from '@tanstack/react-query';
import {
  ArrowRightLeft,
  Box,
  Building2,
  CalendarDays,
  Focus,
  Gamepad2,
  Inbox,
  Keyboard,
  LifeBuoy,
  ListChecks,
  ListTodo,
  Monitor,
  Moon,
  Palette,
  Plus,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Split,
  StepForward,
  Sun,
  Tag,
  Target,
  Trash2,
  Tv,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { useTriageCounts } from '../lib/useTriageCounts';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { matchPath, useLocation, useNavigate } from 'react-router';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import {
  PHOSPHORS,
  setAppearance,
  setPhosphor,
  setThemeName,
  useAppearance,
  useCrt,
  useThemeName,
  type Appearance,
  type ThemeName,
} from '../lib/theme';
import { IDENTIFIER, issueValue, rank } from '../lib/issueSearch';
import { getRecentIssueIds } from '../lib/recentIssues';
import { agentPanel } from '../lib/agentPanel';
import { useAgentOffered } from '../lib/sidebar';
import { useTRPC } from '../lib/trpc';
import { useMoveToTeam } from '../lib/useMoveToTeam';
import { useFavorites } from '../lib/favorites';
import { useWorkspaces } from '../lib/auth';
import { openWorkspace } from '../lib/workspace';
import { InitiativeStatusIcon, ProjectStatusIcon, StatusIcon } from './Icons';
import { FavoriteIcon, favoritePath } from './SidebarFavorites';
import { needsAllIcons, TeamIcon, teamIconFor, useAllIcons } from './TeamIcon';

/**
 * A nested page of the palette: "Move to team…" for the issue on screen, or one of the
 * "O then …" pickers (open an issue / favorite / project / team / initiative).
 */
export type PalettePage =
  | 'move-team'
  | 'open-issue'
  | 'open-favorite'
  | 'open-project'
  | 'open-team'
  | 'open-initiative'
  | null;

const PAGE_PLACEHOLDERS: Record<Exclude<PalettePage, 'move-team' | null>, string> = {
  'open-issue': 'Open issue…',
  'open-favorite': 'Open a favorite…',
  'open-project': 'Open a project…',
  'open-team': 'Open a team…',
  'open-initiative': 'Open an initiative…',
};

type Cmd = {
  id: string;
  label: string;
  hint?: string;
  keywords?: string[];
  Icon: LucideIcon;
  current?: boolean;
  /** The command opens another dialog, so it runs only after this one has fully closed. */
  opensDialog?: boolean;
  /** The command opens a page of the palette (a nested list), so the palette stays open. */
  opensPage?: boolean;
  run: () => void;
};

const APPEARANCES: { value: Appearance; label: string; Icon: LucideIcon }[] = [
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'dark', label: 'Dark', Icon: Moon },
  { value: 'system', label: 'System', Icon: Monitor },
];

const THEMES: { value: ThemeName; label: string; Icon: LucideIcon }[] = [
  { value: 'default', label: 'Default', Icon: Palette },
  { value: 'cartoon', label: 'Cartoon', Icon: Gamepad2 },
  { value: 'console', label: 'Console', Icon: Tv },
];

export function CommandPalette({
  open,
  initialPage = null,
  onOpenChange,
  onCreateIssue,
  onCreateProject,
  onCreateInitiative,
  onCreateTeam,
  onShowShortcuts,
  onCustomizeSidebar,
  onContactSupport,
}: {
  open: boolean;
  /** The page it opens on (the "O then …" shortcuts); the root list when null. */
  initialPage?: PalettePage;
  onOpenChange: (open: boolean) => void;
  onCreateIssue: () => void;
  onCreateProject: () => void;
  onCreateInitiative: () => void;
  onCreateTeam: () => void;
  onShowShortcuts: () => void;
  onCustomizeSidebar: () => void;
  onContactSupport: () => void;
}) {
  const { all: workspaces, current: currentWorkspace } = useWorkspaces();
  const agentOffered = useAgentOffered();
  const trpc = useTRPC();
  const navigate = useNavigate();
  const appearance = useAppearance();
  const theme = useThemeName();
  const crt = useCrt();
  const [search, setSearch] = useState('');
  // A command that opens another dialog must wait until this one is gone: while it is open, Radix
  // traps focus, so the new dialog's autofocus would be pulled straight back. It runs from
  // `onCloseAutoFocus`, which fires once the trap is released.
  const afterClose = useRef<(() => void) | null>(null);
  // Radix returns focus to a Dialog.Trigger, and the palette has none, so remember it ourselves.
  const returnFocusTo = useRef<HTMLElement | null>(null);

  const { data: teams } = useQuery(trpc.team.list.queryOptions());
  const allIcons = useAllIcons(open && !!teams?.some((team) => needsAllIcons(team.icon)));
  // Fetched on first open, then served from the query cache. The palette only lists issues once
  // the user has typed something, so this never renders more than the matches.
  const issues = useQuery(trpc.issue.list.queryOptions({ limit: 500 }, { enabled: open }));

  // The issue on screen (its page, or the inbox's preview), for the "Issue" commands. Same query
  // as the page's, so it is already cached.
  const { pathname } = useLocation();
  const issueRef = (matchPath('/issue/:ref', pathname) ?? matchPath('/inbox/:ref', pathname))
    ?.params.ref;
  const { data: current } = useQuery(
    trpc.issue.get.queryOptions({ ref: issueRef ?? '' }, { enabled: open && !!issueRef }),
  );
  const issue = issueRef && current && !current.deletedAt ? current : null;
  const moveToTeam = useMoveToTeam();
  // A nested page: "Move to team…" swaps the list for the teams. Backspace in the
  // empty field or Esc goes back.
  const [page, setPage] = useState<PalettePage>(null);
  const openPage = (next: typeof page) => {
    setPage(next);
    setSearch('');
  };

  // Every open starts from a clean field, on the root page.
  useEffect(() => {
    if (open) {
      afterClose.current = null;
      setPage(initialPage);
    } else {
      setSearch('');
      setPage(null);
    }
  }, [open, initialPage]);

  const projects = useQuery(
    trpc.project.list.queryOptions(undefined, { enabled: open && page === 'open-project' }),
  );
  const initiatives = useQuery(
    trpc.initiative.list.queryOptions(undefined, { enabled: open && page === 'open-initiative' }),
  );
  const favorites = useFavorites();
  const triageKeys = useTriageCounts()?.teamKeys;

  const query = search.trim();

  const close = () => onOpenChange(false);

  const navigation = useMemo<Cmd[]>(() => {
    const go = (to: string) => () => navigate(to);
    return [
      {
        id: 'nav-inbox',
        label: 'Inbox',
        keywords: ['notifications'],
        Icon: Inbox,
        run: go('/inbox'),
      },
      {
        id: 'nav-triage',
        label: 'Triage',
        keywords: ['unrouted', 'intake', 'accept', 'decline'],
        Icon: Split,
        run: go('/triage'),
      },
      {
        id: 'nav-mine',
        label: 'Issues',
        keywords: ['my issues', 'mine', 'assigned', 'created', 'subscribed', 'activity'],
        Icon: Focus,
        run: go('/my-issues'),
      },
      { id: 'nav-all', label: 'All issues', Icon: ListTodo, run: go('/') },
      {
        id: 'nav-checklist',
        label: 'Checklist',
        keywords: ['todo', 'checkbox'],
        Icon: ListChecks,
        run: go('/checklist'),
      },
      { id: 'nav-projects', label: 'Projects', Icon: Box, run: go('/projects') },
      {
        id: 'nav-next',
        label: 'Next actions',
        keywords: ['projects', 'gtd'],
        Icon: StepForward,
        run: go('/projects/next'),
      },
      {
        id: 'nav-initiatives',
        label: 'Initiatives',
        keywords: ['goals', 'roadmap'],
        Icon: Target,
        run: go('/initiatives'),
      },
      {
        id: 'nav-upcoming',
        label: 'Upcoming',
        keywords: ['due', 'calendar', 'schedule', 'agenda'],
        Icon: CalendarDays,
        run: go('/upcoming'),
      },
      { id: 'nav-week', label: 'Week board', Icon: CalendarDays, run: go('/upcoming/week') },
      {
        id: 'nav-month',
        label: 'Month calendar',
        keywords: ['upcoming', 'due', 'calendar'],
        Icon: CalendarDays,
        run: go('/upcoming/month'),
      },
      { id: 'nav-teams', label: 'Teams', Icon: Users, run: go('/teams') },
      ...(teams ?? []).flatMap<Cmd>((team) => [
        {
          id: `nav-team-${team.key}`,
          label: `${team.name} issues`,
          hint: team.key,
          keywords: [team.key, 'team', 'list'],
          Icon: teamIconFor(team.icon, allIcons) ?? ListTodo,
          run: go(`/team/${team.key}`),
        },
        {
          id: `nav-team-${team.key}-week`,
          label: `${team.name} week board`,
          hint: team.key,
          keywords: [team.key, 'team'],
          Icon: CalendarDays,
          run: go(`/team/${team.key}/week`),
        },
        ...(triageKeys?.includes(team.key)
          ? [
              {
                id: `nav-team-${team.key}-triage`,
                label: `${team.name} triage`,
                hint: team.key,
                keywords: [team.key, 'team', 'triage'],
                Icon: ArrowRightLeft,
                run: go(`/team/${team.key}/triage`),
              },
            ]
          : []),
      ]),
      { id: 'nav-settings', label: 'Settings', Icon: Settings, run: go('/settings') },
      {
        id: 'nav-labels',
        label: 'Labels',
        keywords: ['label groups', 'settings', 'tags'],
        Icon: Tag,
        run: go('/settings/labels'),
      },
      {
        id: 'nav-trash',
        label: 'Trash',
        keywords: ['deleted', 'restore', 'bin'],
        Icon: Trash2,
        run: go('/trash'),
      },
    ];
  }, [teams, allIcons, navigate, triageKeys]);

  const actions: Cmd[] = [
    {
      id: 'create-issue',
      label: 'Create issue',
      keywords: ['new', 'add', 'task'],
      Icon: Plus,
      opensDialog: true,
      run: onCreateIssue,
    },
    {
      id: 'create-project',
      label: 'New project',
      keywords: ['new', 'add', 'project'],
      Icon: Box,
      opensDialog: true,
      run: onCreateProject,
    },
    {
      id: 'create-initiative',
      label: 'New initiative',
      keywords: ['new', 'add', 'initiative', 'goal'],
      Icon: Target,
      opensDialog: true,
      run: onCreateInitiative,
    },
    {
      id: 'create-team',
      label: 'New team',
      keywords: ['new', 'add', 'team'],
      Icon: Users,
      opensDialog: true,
      run: onCreateTeam,
    },
    {
      id: 'create-workspace',
      label: 'New workspace',
      keywords: ['new', 'add', 'create', 'workspace'],
      Icon: Building2,
      run: () => navigate('/new-workspace'),
    },
    ...(agentOffered
      ? [
          {
            id: 'ask-agent',
            label: 'Ask agent',
            keywords: ['agent', 'ai', 'chat', 'claude', 'assistant', 'ask'],
            Icon: Sparkles,
            opensDialog: true,
            run: agentPanel.open,
          },
        ]
      : []),
    {
      id: 'customize-sidebar',
      label: 'Customize sidebar',
      keywords: ['hide', 'show', 'pages', 'navigation', 'reorder'],
      Icon: SlidersHorizontal,
      opensDialog: true,
      run: onCustomizeSidebar,
    },
    {
      id: 'show-shortcuts',
      label: 'Keyboard shortcuts',
      keywords: ['keys', 'hotkeys', 'help', 'cheatsheet'],
      Icon: Keyboard,
      opensDialog: true,
      run: onShowShortcuts,
    },
    {
      id: 'contact-support',
      label: 'Contact support',
      keywords: ['help', 'feedback', 'bug', 'report', 'problem', 'github'],
      Icon: LifeBuoy,
      opensDialog: true,
      run: onContactSupport,
    },
  ];

  const switches: Cmd[] = workspaces
    .filter((w) => w !== currentWorkspace)
    .map((w) => ({
      id: `workspace-${w.slug}`,
      label: `Switch to ${w.name}`,
      hint: w.slug,
      keywords: ['workspace', 'change'],
      Icon: Building2,
      run: () => openWorkspace(w.slug),
    }));

  const issueCommands: Cmd[] = issue
    ? [
        {
          id: 'issue-move-team',
          label: 'Move to team…',
          keywords: ['team', 'move', 'transfer'],
          Icon: Users,
          opensPage: true,
          run: () => openPage('move-team'),
        },
      ]
    : [];

  const appearances: Cmd[] = APPEARANCES.map(({ value, label, Icon }) => ({
    id: `appearance-${value}`,
    label: `Appearance: ${label}`,
    keywords: ['theme', 'color', 'mode', 'light', 'dark'],
    Icon,
    current: appearance === value,
    run: () => setAppearance(value),
  }));
  const themes: Cmd[] = THEMES.map(({ value, label, Icon }) => ({
    id: `theme-${value}`,
    label: `Theme: ${label}`,
    keywords: ['appearance', 'color', 'style', 'look'],
    Icon,
    current: theme === value,
    run: () => setThemeName(value),
  }));
  // Picking a phosphor also switches to the console theme, so one command does both.
  const phosphors: Cmd[] = PHOSPHORS.map(({ value, label }) => ({
    id: `phosphor-${value}`,
    label: `Console: ${label}`,
    keywords: ['appearance', 'color', 'crt', 'retro', 'terminal', 'phosphor', 'theme'],
    Icon: Tv,
    current: theme === 'console' && crt.phosphor === value,
    run: () => {
      setPhosphor(value);
      setThemeName('console');
    },
  }));

  const renderCmd = (cmd: Cmd) => (
    <CommandItem
      key={cmd.id}
      value={cmd.hint ? `${cmd.label} ${cmd.hint}` : cmd.label}
      keywords={cmd.keywords}
      // The item's built-in check mark is shown for `data-checked`.
      data-checked={cmd.current}
      onSelect={() => {
        if (cmd.opensPage) return cmd.run();
        if (cmd.opensDialog) afterClose.current = cmd.run;
        close();
        if (!cmd.opensDialog) cmd.run();
      }}
    >
      <cmd.Icon className="text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate">{cmd.label}</span>
      {cmd.hint && <span className="font-mono text-xs text-muted-foreground">{cmd.hint}</span>}
      {/* The check mark is drawn by CommandItem for `data-checked` and has no name of its own. */}
      {cmd.current && <span className="sr-only">(current)</span>}
    </CommandItem>
  );

  const go = (to: string) => {
    close();
    navigate(to);
  };
  const renderIssue = (issue: NonNullable<typeof issues.data>[number]) => (
    <CommandItem
      key={issue.id}
      value={issueValue(issue)}
      onSelect={() => go(`/issue/${issue.identifier}`)}
    >
      <StatusIcon type={issue.state.type} />
      <span className="w-16 shrink-0 font-mono text-xs text-muted-foreground">
        {issue.identifier}
      </span>
      <span className="min-w-0 flex-1 truncate">{issue.title}</span>
      <span className="text-xs text-muted-foreground">{issue.state.name}</span>
    </CommandItem>
  );

  const matches = query ? (issues.data ?? []) : [];
  // The issue search's empty state: what was opened last, newest first (read on each open).
  const recents = useMemo(() => {
    if (!open) return [];
    const byId = new Map((issues.data ?? []).map((i) => [i.id, i]));
    return getRecentIssueIds().flatMap((id) => byId.get(id) ?? []);
  }, [open, issues.data]);
  const knownIdentifier = (id: string) =>
    (issues.data ?? []).some((i) => i.identifier.toLowerCase() === id.toLowerCase());
  const directId = IDENTIFIER.test(query) && !knownIdentifier(query) ? query.toUpperCase() : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        onOpenAutoFocus={() => {
          returnFocusTo.current = document.activeElement as HTMLElement | null;
        }}
        onEscapeKeyDown={(e) => {
          // A page the palette was opened on ("O then P") has nothing to go back to.
          if (!page || page === initialPage) return;
          e.preventDefault();
          openPage(null);
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          const next = afterClose.current;
          afterClose.current = null;
          if (next) return next();
          if (returnFocusTo.current?.isConnected) returnFocusTo.current.focus();
        }}
        className="top-[15vh] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-xl"
      >
        <DialogTitle className="sr-only">Command palette</DialogTitle>
        <DialogDescription className="sr-only">Search issues or run a command.</DialogDescription>
        <Command
          label="Command palette"
          filter={rank}
          loop
          onKeyDown={(e) => {
            if (page && page !== initialPage && e.key === 'Backspace' && !search) {
              e.preventDefault();
              openPage(null);
            }
          }}
        >
          <CommandInput
            value={search}
            onValueChange={setSearch}
            placeholder={
              page === 'move-team' && issue
                ? `Move ${issue.identifier} to team…`
                : page && page !== 'move-team'
                  ? PAGE_PLACEHOLDERS[page]
                  : 'Search issues or type a command…'
            }
          />
          <CommandList className="max-h-[50vh]">
            <CommandEmpty className="text-muted-foreground">No results.</CommandEmpty>

            {page === 'open-issue' ? (
              <>
                {directId && (
                  <CommandGroup heading="Jump to">
                    <CommandItem
                      value={`Go to ${directId}`}
                      onSelect={() => go(`/issue/${directId}`)}
                    >
                      <span className="min-w-0 flex-1 truncate">
                        Go to <span className="font-mono">{directId}</span>
                      </span>
                    </CommandItem>
                  </CommandGroup>
                )}
                {!query && recents.length > 0 && (
                  <CommandGroup heading="Recently opened">{recents.map(renderIssue)}</CommandGroup>
                )}
                {!query && recents.length === 0 && (
                  <Hint>
                    {issues.isPending ? 'Loading issues…' : 'Type an ID or part of a title.'}
                  </Hint>
                )}
                {query && issues.isPending && <Hint>Loading issues…</Hint>}
                {matches.length > 0 && (
                  <CommandGroup heading="Issues">{matches.map(renderIssue)}</CommandGroup>
                )}
              </>
            ) : page === 'open-favorite' ? (
              <CommandGroup heading="Favorites">
                {(favorites.data?.favorites ?? []).map((f) => (
                  <CommandItem
                    key={f.id}
                    value={`${f.name} ${f.id}`}
                    onSelect={() => go(favoritePath(f))}
                  >
                    <span className="flex size-3.5 shrink-0 items-center justify-center">
                      <FavoriteIcon favorite={f} />
                    </span>
                    <span className="min-w-0 flex-1 truncate">{f.name}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : page === 'open-project' ? (
              <CommandGroup heading="Projects">
                {projects.isPending && <Hint>Loading projects…</Hint>}
                {(projects.data ?? []).map((p) => (
                  <CommandItem
                    key={p.id}
                    value={`${p.name} ${p.id}`}
                    onSelect={() => go(`/project/${p.id}`)}
                  >
                    <ProjectStatusIcon status={p.status} />
                    <span className="min-w-0 flex-1 truncate">{p.name}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : page === 'open-initiative' ? (
              <CommandGroup heading="Initiatives">
                {initiatives.isPending && <Hint>Loading initiatives…</Hint>}
                {(initiatives.data ?? []).map((i) => (
                  <CommandItem
                    key={i.id}
                    value={`${i.name} ${i.id}`}
                    onSelect={() => go(`/initiative/${i.id}`)}
                  >
                    <InitiativeStatusIcon status={i.status} />
                    <span className="min-w-0 flex-1 truncate">{i.name}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : page === 'open-team' ? (
              <CommandGroup heading="Teams">
                {(teams ?? []).map((team) => (
                  <CommandItem
                    key={team.id}
                    value={`${team.name} ${team.key}`}
                    style={team.depth ? { paddingLeft: 8 + team.depth * 12 } : undefined}
                    onSelect={() => go(`/team/${team.key}`)}
                  >
                    <TeamIcon icon={team.icon} teamKey={team.key} className="size-3.5 text-[9px]" />
                    <span className="min-w-0 flex-1 truncate">{team.name}</span>
                    <span className="font-mono text-xs text-muted-foreground">{team.key}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : page === 'move-team' && issue ? (
              <CommandGroup heading="Teams">
                {(teams ?? []).map((team) => (
                  <CommandItem
                    key={team.id}
                    value={`${team.name} ${team.key}`}
                    data-checked={team.id === issue.teamId}
                    style={team.depth ? { paddingLeft: 8 + team.depth * 12 } : undefined}
                    onSelect={() => {
                      close();
                      if (team.id !== issue.teamId) moveToTeam(issue, team.id);
                    }}
                  >
                    <TeamIcon icon={team.icon} teamKey={team.key} className="size-3.5 text-[9px]" />
                    <span className="min-w-0 flex-1 truncate">{team.name}</span>
                    <span className="font-mono text-xs text-muted-foreground">{team.key}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : (
              <>
                {/* First: acting on the issue on screen is the likeliest intent, and typing "move"
                    must not open an issue whose title happens to contain the word. */}
                {issue && (
                  <CommandGroup heading={`Issue ${issue.identifier}`}>
                    {issueCommands.map(renderCmd)}
                  </CommandGroup>
                )}

                {directId && (
                  <CommandGroup heading="Jump to">
                    <CommandItem
                      value={`Go to ${directId}`}
                      onSelect={() => {
                        close();
                        navigate(`/issue/${directId}`);
                      }}
                    >
                      <span className="min-w-0 flex-1 truncate">
                        Go to <span className="font-mono">{directId}</span>
                      </span>
                    </CommandItem>
                  </CommandGroup>
                )}

                {matches.length > 0 && (
                  <CommandGroup heading="Issues">{matches.map(renderIssue)}</CommandGroup>
                )}

                {query && issues.isPending && <Hint>Loading issues…</Hint>}
                {query && issues.error && (
                  <Hint danger>Couldn't load issues: {issues.error.message}</Hint>
                )}

                <CommandGroup heading="Navigation">{navigation.map(renderCmd)}</CommandGroup>
                {switches.length > 0 && (
                  <CommandGroup heading="Workspaces">{switches.map(renderCmd)}</CommandGroup>
                )}
                <CommandGroup heading="Actions">{actions.map(renderCmd)}</CommandGroup>
                <CommandGroup heading="Theme">
                  {[...appearances, ...themes, ...phosphors].map(renderCmd)}
                </CommandGroup>
              </>
            )}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}

function Hint({ children, danger }: { children: ReactNode; danger?: boolean }) {
  return (
    <p className={`px-2 py-2 text-xs ${danger ? 'text-destructive' : 'text-muted-foreground'}`}>
      {children}
    </p>
  );
}
