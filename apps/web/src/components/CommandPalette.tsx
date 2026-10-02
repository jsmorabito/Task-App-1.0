import { useQuery } from '@tanstack/react-query';
import {
  Box,
  CalendarDays,
  Gamepad2,
  Inbox,
  ListTodo,
  Monitor,
  Moon,
  Keyboard,
  Palette,
  Plus,
  Settings,
  Sun,
  Target,
  Trash2,
  Tv,
  Users,
  type LucideIcon,
} from 'lucide-react';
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
import { useTRPC } from '../lib/trpc';
import { useMoveToTeam } from '../lib/useMoveToTeam';
import { StatusIcon } from './Icons';
import { needsAllIcons, TeamIcon, teamIconFor, useAllIcons } from './TeamIcon';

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
  { value: 'humongous', label: 'Humongous', Icon: Gamepad2 },
  { value: 'console', label: 'Console', Icon: Tv },
];

// A complete issue identifier: team key, dash, number (e.g. TSK-812).
const IDENTIFIER = /^[a-z][a-z0-9]*-\d+$/i;

// Issue rows carry `"<IDENTIFIER> <title>"` as their cmdk value; see `rank`.
const ISSUE_VALUE = /^([a-z][a-z0-9]*-\d+) /i;

/**
 * cmdk's default scoring is fuzzy: it matches any string containing the query's letters in order,
 * so "sett" would list half the commands and "tsk-99" would put TSK-191 first. Rank in tiers
 * instead, and treat anything that isn't a plain text match as no match: exact issue identifier,
 * identifier prefix, label prefix, the query anywhere, then every word of the query somewhere.
 */
function rank(value: string, search: string, keywords: string[] = []): number {
  if (value.startsWith('Go to ')) return 1; // only rendered when the query is an identifier
  const query = search.trim().toLowerCase();
  const text = value.toLowerCase();

  const id = ISSUE_VALUE.exec(value)?.[1]?.toLowerCase();
  if (id === query) return 1;
  if (id?.startsWith(query)) return 0.9;
  if (text.startsWith(query)) return 0.9;

  const haystack = [text, ...keywords.map((k) => k.toLowerCase())].join(' ');
  if (haystack.includes(query)) return 0.7;
  return query.split(/\s+/).every((word) => haystack.includes(word)) ? 0.5 : 0;
}

export function CommandPalette({
  open,
  onOpenChange,
  onCreateIssue,
  onCreateProject,
  onCreateInitiative,
  onCreateTeam,
  onShowShortcuts,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreateIssue: () => void;
  onCreateProject: () => void;
  onCreateInitiative: () => void;
  onCreateTeam: () => void;
  onShowShortcuts: () => void;
}) {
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
  // A nested page, like Linear's: "Move to team…" swaps the list for the teams. Backspace in the
  // empty field or Esc goes back.
  const [page, setPage] = useState<'move-team' | null>(null);
  const openPage = (next: typeof page) => {
    setPage(next);
    setSearch('');
  };

  // Every open starts from a clean field, on the root page.
  useEffect(() => {
    if (open) afterClose.current = null;
    else {
      setSearch('');
      setPage(null);
    }
  }, [open]);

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
      { id: 'nav-all', label: 'All issues', Icon: ListTodo, run: go('/') },
      { id: 'nav-projects', label: 'Projects', Icon: Box, run: go('/projects') },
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
      ]),
      { id: 'nav-settings', label: 'Settings', Icon: Settings, run: go('/settings') },
      {
        id: 'nav-trash',
        label: 'Trash',
        keywords: ['deleted', 'restore', 'bin'],
        Icon: Trash2,
        run: go('/trash'),
      },
    ];
  }, [teams, allIcons, navigate]);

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
      id: 'show-shortcuts',
      label: 'Keyboard shortcuts',
      keywords: ['keys', 'hotkeys', 'help', 'cheatsheet'],
      Icon: Keyboard,
      opensDialog: true,
      run: onShowShortcuts,
    },
  ];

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

  const matches = query ? (issues.data ?? []) : [];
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
          if (!page) return;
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
            if (page && e.key === 'Backspace' && !search) {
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
                : 'Search issues or type a command…'
            }
          />
          <CommandList className="max-h-[50vh]">
            <CommandEmpty className="text-muted-foreground">No results.</CommandEmpty>

            {page === 'move-team' && issue ? (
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
                  <CommandGroup heading="Issues">
                    {matches.map((issue) => (
                      <CommandItem
                        key={issue.id}
                        value={`${issue.identifier} ${issue.title}`}
                        onSelect={() => {
                          close();
                          navigate(`/issue/${issue.identifier}`);
                        }}
                      >
                        <StatusIcon type={issue.state.type} />
                        <span className="w-16 shrink-0 font-mono text-xs text-muted-foreground">
                          {issue.identifier}
                        </span>
                        <span className="min-w-0 flex-1 truncate">{issue.title}</span>
                        <span className="text-xs text-muted-foreground">{issue.state.name}</span>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                )}

                {query && issues.isPending && <Hint>Loading issues…</Hint>}
                {query && issues.error && (
                  <Hint danger>Couldn't load issues: {issues.error.message}</Hint>
                )}

                <CommandGroup heading="Navigation">{navigation.map(renderCmd)}</CommandGroup>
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
