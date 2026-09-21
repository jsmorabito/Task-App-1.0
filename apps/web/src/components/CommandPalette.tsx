import * as Dialog from '@radix-ui/react-dialog';
import { useQuery } from '@tanstack/react-query';
import { Command } from 'cmdk';
import {
  CalendarDays,
  Check,
  ListTodo,
  Monitor,
  Moon,
  Plus,
  Settings,
  Sun,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { setThemePreference, useThemePreference, type ThemePreference } from '../lib/theme';
import { useTRPC } from '../lib/trpc';
import { StatusIcon } from './Icons';

type Cmd = {
  id: string;
  label: string;
  hint?: string;
  keywords?: string[];
  Icon: LucideIcon;
  current?: boolean;
  /** The command opens another dialog, so it runs only after this one has fully closed. */
  opensDialog?: boolean;
  run: () => void;
};

const THEMES: { value: ThemePreference; label: string; Icon: LucideIcon }[] = [
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'dark', label: 'Dark', Icon: Moon },
  { value: 'system', label: 'System', Icon: Monitor },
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

const groupCls =
  '[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-2 ' +
  '[&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium ' +
  '[&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wide ' +
  '[&_[cmdk-group-heading]]:text-muted';

const itemCls =
  'flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-sm ' +
  'data-[selected=true]:bg-raised';

export function CommandPalette({
  open,
  onOpenChange,
  onCreateIssue,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreateIssue: () => void;
}) {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const theme = useThemePreference();
  const [search, setSearch] = useState('');
  // A command that opens another dialog must wait until this one is gone: while it is open, Radix
  // traps focus, so the new dialog's autofocus would be pulled straight back. It runs from
  // `onCloseAutoFocus`, which fires once the trap is released.
  const afterClose = useRef<(() => void) | null>(null);
  // Radix returns focus to a Dialog.Trigger, and the palette has none, so remember it ourselves.
  const returnFocusTo = useRef<HTMLElement | null>(null);

  const { data: teams } = useQuery(trpc.team.list.queryOptions());
  // Fetched on first open, then served from the query cache. The palette only lists issues once
  // the user has typed something, so this never renders more than the matches.
  const issues = useQuery(trpc.issue.list.queryOptions({ limit: 500 }, { enabled: open }));

  // Every open starts from a clean field.
  useEffect(() => {
    if (open) afterClose.current = null;
    else setSearch('');
  }, [open]);

  const query = search.trim();

  const close = () => onOpenChange(false);

  const navigation = useMemo<Cmd[]>(() => {
    const go = (to: string) => () => navigate(to);
    return [
      { id: 'nav-all', label: 'All issues', Icon: ListTodo, run: go('/') },
      { id: 'nav-week', label: 'Week board', Icon: CalendarDays, run: go('/week') },
      ...(teams ?? []).flatMap<Cmd>((team) => [
        {
          id: `nav-team-${team.key}`,
          label: `${team.name} issues`,
          hint: team.key,
          keywords: [team.key, 'team', 'list'],
          Icon: ListTodo,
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
    ];
  }, [teams, navigate]);

  const actions: Cmd[] = [
    {
      id: 'create-issue',
      label: 'Create issue',
      keywords: ['new', 'add', 'task'],
      Icon: Plus,
      opensDialog: true,
      run: onCreateIssue,
    },
  ];

  const themes: Cmd[] = THEMES.map(({ value, label, Icon }) => ({
    id: `theme-${value}`,
    label: `Theme: ${label}`,
    keywords: ['appearance', 'color', 'mode'],
    Icon,
    current: theme === value,
    run: () => setThemePreference(value),
  }));

  const renderCmd = (cmd: Cmd) => (
    <Command.Item
      key={cmd.id}
      value={cmd.hint ? `${cmd.label} ${cmd.hint}` : cmd.label}
      keywords={cmd.keywords}
      onSelect={() => {
        if (cmd.opensDialog) afterClose.current = cmd.run;
        close();
        if (!cmd.opensDialog) cmd.run();
      }}
      className={itemCls}
    >
      <cmd.Icon size={14} className="shrink-0 text-muted" />
      <span className="min-w-0 flex-1 truncate">{cmd.label}</span>
      {cmd.hint && <span className="font-mono text-xs text-muted">{cmd.hint}</span>}
      {cmd.current && <Check size={14} className="text-accent" aria-label="Current" />}
    </Command.Item>
  );

  const matches = query ? (issues.data ?? []) : [];
  const knownIdentifier = (id: string) =>
    (issues.data ?? []).some((i) => i.identifier.toLowerCase() === id.toLowerCase());
  const directId = IDENTIFIER.test(query) && !knownIdentifier(query) ? query.toUpperCase() : null;

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
        <Dialog.Content
          aria-describedby={undefined}
          onOpenAutoFocus={() => {
            returnFocusTo.current = document.activeElement as HTMLElement | null;
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            const next = afterClose.current;
            afterClose.current = null;
            if (next) return next();
            if (returnFocusTo.current?.isConnected) returnFocusTo.current.focus();
          }}
          className="fixed left-1/2 top-[15vh] z-50 w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-xl border border-border bg-panel text-fg shadow-2xl"
        >
          <Dialog.Title className="sr-only">Command palette</Dialog.Title>
          <Command label="Command palette" filter={rank} loop>
            <Command.Input
              value={search}
              onValueChange={setSearch}
              placeholder="Search issues or type a command…"
              className="w-full border-b border-border bg-transparent px-4 py-3 text-base outline-none placeholder:text-muted"
            />
            <Command.List className="max-h-[50vh] overflow-y-auto p-2">
              <Command.Empty className="px-2 py-6 text-center text-sm text-muted">
                No results.
              </Command.Empty>

              {directId && (
                <Command.Group heading="Jump to" className={groupCls}>
                  <Command.Item
                    value={`Go to ${directId}`}
                    onSelect={() => {
                      close();
                      navigate(`/issue/${directId}`);
                    }}
                    className={itemCls}
                  >
                    <span className="min-w-0 flex-1 truncate">
                      Go to <span className="font-mono">{directId}</span>
                    </span>
                  </Command.Item>
                </Command.Group>
              )}

              {matches.length > 0 && (
                <Command.Group heading="Issues" className={groupCls}>
                  {matches.map((issue) => (
                    <Command.Item
                      key={issue.id}
                      value={`${issue.identifier} ${issue.title}`}
                      onSelect={() => {
                        close();
                        navigate(`/issue/${issue.identifier}`);
                      }}
                      className={itemCls}
                    >
                      <StatusIcon type={issue.state.type} />
                      <span className="w-16 shrink-0 font-mono text-xs text-muted">
                        {issue.identifier}
                      </span>
                      <span className="min-w-0 flex-1 truncate">{issue.title}</span>
                      <span className="text-xs text-muted">{issue.state.name}</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}

              {query && issues.isPending && <Hint>Loading issues…</Hint>}
              {query && issues.error && (
                <Hint danger>Couldn't load issues: {issues.error.message}</Hint>
              )}

              <Command.Group heading="Navigation" className={groupCls}>
                {navigation.map(renderCmd)}
              </Command.Group>
              <Command.Group heading="Actions" className={groupCls}>
                {actions.map(renderCmd)}
              </Command.Group>
              <Command.Group heading="Theme" className={groupCls}>
                {themes.map(renderCmd)}
              </Command.Group>
            </Command.List>
          </Command>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Hint({ children, danger }: { children: ReactNode; danger?: boolean }) {
  return <p className={`px-2 py-2 text-xs ${danger ? 'text-danger' : 'text-muted'}`}>{children}</p>;
}
