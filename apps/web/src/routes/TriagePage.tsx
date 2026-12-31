import { useQuery } from '@tanstack/react-query';
import { cn } from 'cn';
import { AlarmClock, ArrowRightLeft, Check, ChevronRight, Split, X } from 'lucide-react';
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Kbd } from '@/components/ui/kbd';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { StatusIcon } from '../components/Icons';
import { When } from '../components/IssueActivity';
import { Loading } from '../components/Loading';
import { TeamIcon } from '../components/TeamIcon';
import { openTriageDialog, useTriageShortcuts, type TriageTarget } from '../components/Triage';
import { formatReminder } from '../lib/reminders';
import { SHORTCUTS } from '../lib/shortcuts';
import { useTabs } from '../lib/tabs';
import { useTRPC, type RouterOutputs } from '../lib/trpc';
import { useListNavigation } from '../lib/useListNavigation';
import { useShortcut } from '../lib/useShortcut';
import { useIsPhone } from '../lib/useViewport';
import { IssueDetailPage } from './IssueDetailPage';

type Group = RouterOutputs['triage']['list'][number];
type TriageIssue = Group['issues'][number];

/**
 * `/triage` (the workspace triage: unrouted issues first, then every team's queue) and
 * `/team/:teamKey/triage` (one team's), each with `/:ref` for the opened issue. Like the inbox: a
 * split view on desktop, the issue page on phones; keyed by the tab so opening rows doesn't
 * remount the list. Server: services/triage.ts.
 */
export function TriagePage() {
  const { ref, teamKey } = useParams();
  const { activeId } = useTabs();
  const isPhone = useIsPhone();
  if (isPhone && ref) return <Navigate to={`/issue/${ref}`} replace />;
  return (
    <TriageList
      key={`${activeId}:${teamKey ?? ''}`}
      memoryKey={`${activeId}:${teamKey ?? ''}`}
      teamKey={teamKey?.toUpperCase()}
      split={!isPhone}
      openRef={ref}
    />
  );
}

const targetOf = (issue: TriageIssue): TriageTarget => ({
  id: issue.id,
  identifier: issue.identifier,
  unrouted: issue.team.kind === 'intake',
});

function TriageList({
  memoryKey,
  teamKey,
  split,
  openRef,
}: {
  memoryKey: string;
  teamKey: string | undefined;
  split: boolean;
  openRef: string | undefined;
}) {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const [showSnoozed, setShowSnoozed] = useState(false);
  const {
    data: groups,
    isPending,
    error,
  } = useQuery(
    trpc.triage.list.queryOptions(
      { teamKey, includeSnoozed: showSnoozed },
      { refetchInterval: 60_000 },
    ),
  );
  const base = teamKey ? `/team/${teamKey}/triage` : '/triage';
  const team = teamKey ? groups?.[0]?.team : undefined;
  // No useTabTitle: the preview's issue page sets the tab's title (like the inbox); the URL gives the list's.

  // Empty team sections fold shut (the workspace page); a click opens one anyway.
  const [unfolded, setUnfolded] = useState<Set<string>>(new Set());
  const shown = (g: Group) => !!teamKey || g.issues.length > 0 || unfolded.has(g.team.id);
  const issues = useMemo(
    () => (groups ?? []).flatMap((g) => (shown(g) ? g.issues : [])),
    [groups, unfolded], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const ids = issues.map((i) => i.id);
  const byId = (id: string | null | undefined) => issues.find((i) => i.id === id);
  const opened = issues.find((i) => i.identifier === openRef || i.id === openRef);
  const listRef = useRef<HTMLDivElement>(null);

  const show = useCallback(
    (issue: TriageIssue | undefined) =>
      navigate(issue ? `${base}/${issue.identifier}` : base, { replace: !!openRef }),
    [navigate, base, openRef],
  );
  const open = useCallback(
    (id: string) => {
      const issue = issues.find((i) => i.id === id);
      if (!issue) return;
      if (split) show(issue);
      else navigate(`/issue/${issue.identifier}`);
    },
    [issues, navigate, show, split],
  );
  const followKeys = useCallback((id: string) => openRef && open(id), [openRef, open]);
  const nav = useListNavigation({
    ids,
    onOpen: open,
    memoryKey,
    scrollRef: split ? listRef : undefined,
    onKeySelect: split ? followKeys : undefined,
    anchorId: opened?.id,
  });

  // After an action the issue leaves the queue: select (and preview) its neighbor, like Linear.
  const advanceFrom = (issue: TriageIssue) => () => {
    const at = ids.indexOf(issue.id);
    const next = byId(ids[at + 1]) ?? byId(ids[at - 1]);
    if (next) nav.select(next.id);
    if (opened?.id === issue.id) show(next);
  };
  // A previewed issue that isn't in the list (a link to a snoozed one while snoozed are hidden, a
  // folded group): read it from the issue page's own query, so the keys still reach it.
  const { data: outside } = useQuery({
    ...trpc.issue.get.queryOptions({ ref: openRef ?? '' }),
    enabled: split && !!openRef && !opened,
  });
  const outsideTarget: TriageTarget | undefined =
    !opened && outside && outside.state.type === 'triage' && !outside.deletedAt
      ? {
          id: outside.id,
          identifier: outside.identifier,
          unrouted: outside.team.kind === 'intake',
        }
      : undefined;
  // The keys act on the selected row, else on the one being previewed.
  const current = byId(nav.selected) ?? opened;
  useTriageShortcuts(
    current ? targetOf(current) : outsideTarget,
    current ? advanceFrom(current) : () => show(undefined),
  );
  useShortcut(SHORTCUTS.back, () => show(undefined), { enabled: !!openRef });

  const total = issues.filter((i) => !i.snoozed).length;
  const list = (
    <>
      <header className="sticky top-0 z-10 flex h-10 items-center gap-2 border-b border-border bg-background/90 px-4 backdrop-blur">
        {teamKey ? (
          <ArrowRightLeft className="size-3.5 text-muted-foreground" />
        ) : (
          <Split className="size-3.5 text-muted-foreground" />
        )}
        <h1 className="text-sm font-medium">{team ? `${team.name} triage` : 'Triage'}</h1>
        {total > 0 && <span className="text-sm text-muted-foreground">{total}</span>}
        <Button
          variant={showSnoozed ? 'secondary' : 'ghost'}
          size="sm"
          className="ml-auto"
          aria-pressed={showSnoozed}
          onClick={() => setShowSnoozed((v) => !v)}
        >
          <AlarmClock /> Show snoozed
        </Button>
      </header>

      {error && (
        <p className="p-4 text-sm text-destructive">Couldn't load triage: {error.message}</p>
      )}
      {isPending && <Loading />}
      {groups && groups.length === 0 && (
        <Empty
          title={teamKey ? `${teamKey} has triage off` : 'Triage is off'}
          actions={
            teamKey ? (
              <Button size="sm" variant="outline" asChild>
                <Link to={`/team/${teamKey}/settings`}>Team settings</Link>
              </Button>
            ) : (
              <>
                <Button size="sm" asChild>
                  <Link to="/settings/workspace">Turn on workspace triage</Link>
                </Button>
                <Button size="sm" variant="outline" asChild>
                  <Link to="/teams">Turn it on for a team</Link>
                </Button>
              </>
            )
          }
        >
          {teamKey
            ? "Issues Claude or an integration creates for this team would wait here for you to accept, decline or route. Turn it on in the team's settings."
            : "Issues that Claude, webhooks or connectors create wait here until you accept, decline or route them, instead of landing in your lists. Turn it on for the whole workspace (issues without a team) in Settings, or per team in each team's settings."}
        </Empty>
      )}
      {groups &&
        groups.length > 0 &&
        issues.length === 0 &&
        groups.every((g) => !g.issues.length) && (
          <Empty>
            Nothing to triage. Issues that Claude or an integration creates wait here for you to
            accept, decline or route them.
          </Empty>
        )}

      {groups?.map((g) => (
        <section key={g.team.id}>
          {!teamKey && (
            <Button
              type="button"
              variant="ghost"
              className="sticky top-10 z-[5] h-8 w-full justify-start gap-2 rounded-none border-b border-border bg-panel px-4 text-left font-normal hover:bg-panel"
              aria-expanded={shown(g)}
              onClick={() =>
                setUnfolded((s) => {
                  const next = new Set(s);
                  if (next.has(g.team.id)) next.delete(g.team.id);
                  else next.add(g.team.id);
                  return next;
                })
              }
            >
              <ChevronRight
                className={cn(
                  'size-3.5 text-muted-foreground transition-transform',
                  shown(g) && 'rotate-90',
                )}
              />
              {g.team.kind === 'intake' ? (
                <Split className="size-3.5 text-muted-foreground" />
              ) : (
                <TeamIcon icon={g.team.icon} teamKey={g.team.key} className="size-3.5 text-[9px]" />
              )}
              <span className="font-medium">
                {g.team.kind === 'intake' ? 'Unrouted' : g.team.name}
              </span>
              <span className="text-muted-foreground">{g.issues.length}</span>
            </Button>
          )}
          {shown(g) &&
            g.issues.map((issue) => (
              <TriageRow
                key={issue.id}
                issue={issue}
                rowProps={nav.rowProps(issue.id)}
                open={issue.id === opened?.id}
                onOpen={() => open(issue.id)}
                onOpenFull={() => navigate(`/issue/${issue.identifier}`)}
                onDone={advanceFrom(issue)}
              />
            ))}
        </section>
      ))}

      {issues.length > 0 && (
        <p className="hidden px-4 py-3 text-xs text-muted-foreground desk:block">
          <Kbd>1</Kbd> accept · <Kbd>2</Kbd> decline · <Kbd>3</Kbd> duplicate · <Kbd>H</Kbd> snooze
          · <Kbd>R</Kbd> route
        </p>
      )}
    </>
  );

  if (!split) return <div>{list}</div>;
  return (
    <div className="flex h-full">
      <div
        ref={listRef}
        className="w-[22rem] shrink-0 overflow-y-auto border-r border-border lg:w-96"
      >
        {list}
      </div>
      <section key={openRef ?? ''} className="min-w-0 flex-1 overflow-y-auto">
        {openRef ? (
          <IssueDetailPage />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
            {issues.length ? 'Select an issue to triage it' : null}
          </div>
        )}
      </section>
    </div>
  );
}

function Empty({
  title,
  actions,
  children,
}: {
  title?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-16 text-center text-muted-foreground">
      <ArrowRightLeft className="size-6" />
      {title && <h2 className="text-sm font-medium text-foreground">{title}</h2>}
      <p className="max-w-72 text-sm">{children}</p>
      {actions && <div className="mt-2 flex flex-wrap justify-center gap-2">{actions}</div>}
    </div>
  );
}

function TriageRow({
  issue,
  open,
  rowProps,
  onOpen,
  onOpenFull,
  onDone,
}: {
  issue: TriageIssue;
  open: boolean;
  rowProps: ReturnType<ReturnType<typeof useListNavigation>['rowProps']>;
  onOpen: () => void;
  onOpenFull: () => void;
  onDone: () => void;
}) {
  const target = targetOf(issue);
  const snoozedUntil = issue.triageSnoozedUntil ? new Date(issue.triageSnoozedUntil) : null;
  return (
    <div
      {...rowProps}
      className={cn(
        'group relative scroll-mt-[4.5rem] border-b border-border/60 data-[selected=true]:shadow-[inset_2px_0_0_var(--primary)]',
        open ? 'bg-accent' : 'data-[selected=true]:bg-accent/60',
        issue.snoozed && 'opacity-60',
      )}
    >
      <Link
        to={`/issue/${issue.identifier}`}
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
          e.preventDefault();
          onOpen();
        }}
        onDoubleClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
          onOpenFull();
        }}
        className="block min-w-0 py-2 pr-3 pl-4 text-base desk:py-1.5 desk:text-sm"
      >
        <span className="flex min-w-0 items-center gap-2">
          <StatusIcon type="triage" />
          <span className="shrink-0 font-mono text-xs text-muted-foreground">
            {issue.identifier}
          </span>
          <span className="min-w-0 flex-1 truncate">{issue.title}</span>
        </span>
        <span className="flex min-w-0 items-center gap-2 pl-[22px] text-muted-foreground">
          <span className="min-w-0 flex-1 truncate">
            {issue.snoozed && snoozedUntil ? (
              <>
                <AlarmClock className="mr-1 inline size-3.5 align-[-2px]" />
                Snoozed until {formatReminder(snoozedUntil)}
              </>
            ) : (
              issue.labels.map((l) => l.name).join(', ')
            )}
          </span>
          <span className="shrink-0 text-xs">
            <When at={issue.createdAt} />
          </span>
        </span>
      </Link>
      <div className="absolute right-1 bottom-0.5 flex items-center rounded-md bg-accent desk:opacity-0 desk:group-hover:opacity-100 desk:group-data-[selected=true]:opacity-100 desk:has-focus-visible:opacity-100">
        <RowAction
          label="Accept"
          keyLabel="1"
          onClick={() => openTriageDialog('accept', target, onDone)}
        >
          <Check />
        </RowAction>
        <RowAction
          label="Decline"
          keyLabel="2"
          onClick={() => openTriageDialog('decline', target, onDone)}
        >
          <X />
        </RowAction>
        <RowAction
          label="Snooze"
          keyLabel="H"
          onClick={() => openTriageDialog('snooze', target, onDone)}
        >
          <AlarmClock />
        </RowAction>
      </div>
    </div>
  );
}

function RowAction({
  label,
  keyLabel,
  onClick,
  children,
}: {
  label: string;
  keyLabel: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={label}
          onClick={onClick}
          className="text-muted-foreground"
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        {label} <Kbd>{keyLabel}</Kbd>
      </TooltipContent>
    </Tooltip>
  );
}
