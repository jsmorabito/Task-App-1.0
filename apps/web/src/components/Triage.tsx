import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { cn } from 'cn';
import {
  AlarmClock,
  ArrowRightLeft,
  Check,
  Copy,
  Plus,
  RotateCw,
  Sparkles,
  Split,
  X,
} from 'lucide-react';
import { useState, useSyncExternalStore, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Kbd } from '@/components/ui/kbd';
import { Textarea } from '@/components/ui/textarea';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { formatReminder, parseReminder, reminderPresets } from '../lib/reminders';
import { isSubmitChord, SHORTCUTS, type Shortcut } from '../lib/shortcuts';
import { toast } from '../lib/toast';
import { useTRPC, useTRPCClient } from '../lib/trpc';
import { useShortcut } from '../lib/useShortcut';
import { openRelationDialog } from './IssueRelations';
import { Loading } from './Loading';
import { PickerField } from './Picker';
import { ShortcutKeys } from './ShortcutKeys';
import { TeamIcon } from './TeamIcon';

/*
 * Triage actions (Linear's): Accept (1), Decline (2), Mark as duplicate (3), Snooze (H), and ours,
 * Route to team (R). One app-wide dialog (`TriageDialogHost`, mounted by `Layout`) so the issue
 * page's banner and the Triage pages' rows share it. Duplicate is the relation dialog.
 * Server: services/triage.ts.
 */

/** What the dialogs need to know about the issue. */
export type TriageTarget = {
  id: string;
  identifier: string;
  /** Unrouted: in the workspace triage, so Accept needs a team. */
  unrouted: boolean;
};

type Kind = 'accept' | 'decline' | 'route' | 'snooze';
type Open = { kind: Kind; issue: TriageTarget; onDone?: () => void };

let current: Open | null = null;
const listeners = new Set<() => void>();
const setCurrent = (next: Open | null) => {
  current = next;
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/**
 * Opens one of the triage dialogs for `issue`; `onDone` runs after the action succeeded (a Triage
 * page moves its preview on). From a menu item, call it from the menu's `onCloseAutoFocus`.
 */
export const openTriageDialog = (kind: Kind, issue: TriageTarget, onDone?: () => void) =>
  setCurrent({ kind, issue, onDone });

/** Everything a triage action changes: lists, the issue, the queues, the inbox. */
export function useTriageRefresh() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries(trpc.issue.pathFilter()),
      queryClient.invalidateQueries(trpc.triage.pathFilter()),
      queryClient.invalidateQueries(trpc.milestone.pathFilter()),
      queryClient.invalidateQueries(trpc.inbox.pathFilter()),
    ]);
}

/** 1 / 2 / 3 / H / R on `issue` (an issue in triage), or nothing when null. */
export function useTriageShortcuts(issue: TriageTarget | null | undefined, onDone?: () => void) {
  const on = { enabled: !!issue };
  const open = (kind: Kind) => () => issue && openTriageDialog(kind, issue, onDone);
  useShortcut(SHORTCUTS.triageAccept, open('accept'), on);
  useShortcut(SHORTCUTS.triageDecline, open('decline'), on);
  useShortcut(
    SHORTCUTS.triageDuplicate,
    () => issue && openRelationDialog(issue, 'duplicateOf', { announce: true }),
    on,
  );
  useShortcut(SHORTCUTS.triageSnooze, open('snooze'), on);
  useShortcut(SHORTCUTS.triageRoute, open('route'), on);
}

export function TriageDialogHost() {
  const open = useSyncExternalStore(subscribe, () => current);
  return (
    <Dialog open={!!open} onOpenChange={(next) => !next && setCurrent(null)}>
      {open && (
        <DialogContent className="sm:max-w-md" key={`${open.kind}:${open.issue.id}`}>
          {open.kind === 'snooze' ? <SnoozeForm {...open} /> : <ActionForm {...open} />}
        </DialogContent>
      )}
    </Dialog>
  );
}

const TITLES: Record<Exclude<Kind, 'snooze'>, string> = {
  accept: 'Accept',
  decline: 'Decline',
  route: 'Route',
};

/** Accept / Decline / Route: an optional comment, plus a team (and where it lands) to route. */
function ActionForm({ kind, issue, onDone }: Open) {
  const trpc = useTRPC();
  const refresh = useTriageRefresh();
  const needsTeam = kind === 'route' || (kind === 'accept' && issue.unrouted);
  const { data: teams } = useQuery({ ...trpc.team.list.queryOptions(), enabled: needsTeam });
  const { data: counts } = useQuery({ ...trpc.triage.counts.queryOptions(), enabled: needsTeam });
  const [teamKey, setTeamKey] = useState('');
  const [into, setInto] = useState<'triage' | 'accept'>(kind === 'accept' ? 'accept' : 'triage');
  const [comment, setComment] = useState('');
  const targetHasTriage = !!teamKey && !!counts?.teamKeys.includes(teamKey);
  const done = (label: string) => {
    setCurrent(null);
    toast(label);
    onDone?.();
    return refresh();
  };
  const options = { meta: { errorToast: false as const } };
  const accept = useMutation(trpc.triage.accept.mutationOptions(options));
  const decline = useMutation(trpc.triage.decline.mutationOptions(options));
  const route = useMutation(trpc.triage.route.mutationOptions(options));
  const pending = accept.isPending || decline.isPending || route.isPending;
  const error = accept.error ?? decline.error ?? route.error;

  // Route decides "accept or the team's triage" from the counts: wait for them, or a quick submit
  // would accept an issue meant for the team's queue.
  const notReady = needsTeam && (!teamKey || (kind === 'route' && !counts));
  const submit = async () => {
    if (pending || notReady) return;
    try {
      await run();
    } catch {
      // The form shows the mutation's error; nothing else to do.
    }
  };
  const run = async () => {
    const body = comment.trim() || undefined;
    if (kind === 'decline') {
      await decline.mutateAsync({ ref: issue.id, comment: body });
      return done(`${issue.identifier} declined`);
    }
    if (kind === 'accept' && !issue.unrouted) {
      await accept.mutateAsync({ ref: issue.id, comment: body });
      return done(`${issue.identifier} accepted`);
    }
    const accepted = into === 'accept' || !targetHasTriage;
    const moved = await route.mutateAsync({
      ref: issue.id,
      teamKey,
      accept: accepted,
      comment: body,
    });
    return done(
      `${issue.identifier} → ${moved.identifier}${accepted ? ', accepted' : ", in the team's triage"}`,
    );
  };

  return (
    <form
      className="contents"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      onKeyDown={(e) => {
        if (isSubmitChord(e) && e.currentTarget.contains(e.target as Node)) {
          e.preventDefault();
          void submit();
        }
      }}
    >
      <DialogHeader>
        <DialogTitle>
          {TITLES[kind as Exclude<Kind, 'snooze'>]} {issue.identifier}
        </DialogTitle>
        <DialogDescription>
          {kind === 'accept'
            ? issue.unrouted
              ? "Move it to a team's workflow."
              : "Move it into the team's workflow (its default status)."
            : kind === 'decline'
              ? 'Cancel it. A comment can say why.'
              : "Move it to another team: it gets that team's next identifier, and the old one keeps working."}
        </DialogDescription>
      </DialogHeader>
      {needsTeam && (
        <div className="grid gap-2">
          <PickerField
            value={teamKey}
            searchable
            label="Team"
            placeholder="Team…"
            fallback={{ value: '', label: 'Choose a team…' }}
            options={(teams ?? []).map((t) => ({
              value: t.key,
              label: t.name,
              keywords: [t.key],
              indent: t.depth,
              icon: <TeamIcon icon={t.icon} teamKey={t.key} className="size-3.5 text-[9px]" />,
            }))}
            onChange={setTeamKey}
          />
          {kind === 'route' && (
            <div role="radiogroup" aria-label="Where it lands" className="flex gap-1">
              {(['triage', 'accept'] as const).map((value) => (
                <Button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={into === value}
                  size="sm"
                  variant={into === value ? 'secondary' : 'ghost'}
                  disabled={value === 'triage' && !!teamKey && !targetHasTriage}
                  onClick={() => setInto(value)}
                >
                  {value === 'triage' ? "Into the team's triage" : 'Accept into the workflow'}
                </Button>
              ))}
            </div>
          )}
          {kind === 'route' && teamKey && !targetHasTriage && (
            <p className="text-xs text-muted-foreground">
              That team has triage off: the issue goes straight into its workflow.
            </p>
          )}
        </div>
      )}
      <Textarea
        autoFocus={!needsTeam}
        rows={3}
        placeholder="Add a comment (optional)…"
        value={comment}
        onChange={(e) => setComment(e.target.value)}
      />
      {error && <p className="text-sm text-destructive">{error.message}</p>}
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={() => setCurrent(null)}>
          Cancel
        </Button>
        <Button
          type="submit"
          variant={kind === 'decline' ? 'destructive' : 'default'}
          disabled={pending || notReady}
        >
          {TITLES[kind as Exclude<Kind, 'snooze'>]}
          <Kbd className="ml-1">⌘↵</Kbd>
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Snooze: the reminder presets, or a typed time ("4 pm", "in 3 days"). */
function SnoozeForm({ issue, onDone }: Open) {
  const trpc = useTRPC();
  const refresh = useTriageRefresh();
  const [now] = useState(() => new Date());
  const [text, setText] = useState('');
  const parsed = text.trim() ? parseReminder(text, now) : null;
  const snooze = useMutation(
    trpc.triage.snooze.mutationOptions({ meta: { errorToast: "Couldn't snooze the issue" } }),
  );
  const pick = async (at: Date) => {
    // A failure toasts by itself (the mutation's `errorToast`); keep the dialog open.
    const ok = await snooze.mutateAsync({ ref: issue.id, until: at.toISOString() }).then(
      () => true,
      () => false,
    );
    if (!ok) return;
    setCurrent(null);
    toast(`${issue.identifier} snoozed until ${formatReminder(at)}`);
    onDone?.();
    return refresh();
  };
  return (
    <>
      <DialogHeader>
        <DialogTitle>Snooze {issue.identifier}</DialogTitle>
        <DialogDescription>
          Hidden from triage until then, or until something new happens to it.
        </DialogDescription>
      </DialogHeader>
      <div className="grid gap-1">
        {reminderPresets(now).map((p) => (
          <Button
            key={p.label}
            variant="ghost"
            className="justify-between"
            disabled={snooze.isPending}
            onClick={() => void pick(p.at)}
          >
            {p.label}
            <span className="text-xs text-muted-foreground">{formatReminder(p.at)}</span>
          </Button>
        ))}
      </div>
      <form
        className="grid gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          if (parsed) void pick(parsed);
        }}
      >
        <Input
          autoFocus
          placeholder="Or type a time: 4 pm, in 3 days, next monday…"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <p className="h-4 text-xs text-muted-foreground">
          {text.trim() && (parsed ? `Until ${formatReminder(parsed)} ↵` : "Can't read that time")}
        </p>
      </form>
    </>
  );
}

/**
 * Tops an issue page while the issue is in triage: its actions, or that it is snoozed. `keys`
 * binds 1 / 2 / 3 / H / R (the issue's own page; a Triage page binds them to its selection).
 */
export function TriageBanner({
  issue,
  keys,
  className,
}: {
  issue: {
    id: string;
    identifier: string;
    team: { kind: 'team' | 'intake' };
    triageSnoozedUntil: Date | string | null;
    labels: { name: string }[];
  };
  keys: boolean;
  className?: string;
}) {
  const trpc = useTRPC();
  const refresh = useTriageRefresh();
  const target = {
    id: issue.id,
    identifier: issue.identifier,
    unrouted: issue.team.kind === 'intake',
  };
  useTriageShortcuts(keys ? target : null);
  const snoozedUntil = issue.triageSnoozedUntil ? new Date(issue.triageSnoozedUntil) : null;
  const snoozed = !!snoozedUntil && snoozedUntil.getTime() > Date.now();
  const unsnooze = useMutation(
    trpc.triage.unsnooze.mutationOptions({
      meta: { errorToast: "Couldn't unsnooze" },
      onSuccess: refresh,
    }),
  );
  const action = (kind: Kind) => () => openTriageDialog(kind, target);
  return (
    <div
      role="status"
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border bg-panel px-3 py-2 text-sm',
        className,
      )}
    >
      {target.unrouted ? (
        <Split className="size-3.5 shrink-0 text-muted-foreground" />
      ) : (
        <ArrowRightLeft className="size-3.5 shrink-0 text-muted-foreground" />
      )}
      <p className="min-w-48 flex-1">
        {target.unrouted ? 'Unrouted: waiting in the workspace triage' : 'In triage'}
        {snoozed && (
          <span className="text-muted-foreground">
            {' '}
            · snoozed until {formatReminder(snoozedUntil)}
          </span>
        )}
      </p>
      <div className="flex flex-wrap gap-1">
        <BannerAction shortcut={SHORTCUTS.triageAccept} onClick={action('accept')}>
          <Check /> Accept
        </BannerAction>
        <BannerAction shortcut={SHORTCUTS.triageDecline} onClick={action('decline')}>
          <X /> Decline
        </BannerAction>
        <BannerAction
          shortcut={SHORTCUTS.triageDuplicate}
          onClick={() => openRelationDialog(target, 'duplicateOf', { announce: true })}
        >
          <Copy /> Duplicate
        </BannerAction>
        {snoozed ? (
          <Button
            size="sm"
            variant="ghost"
            disabled={unsnooze.isPending}
            onClick={() => unsnooze.mutate({ ref: issue.id })}
          >
            <AlarmClock /> Unsnooze
          </Button>
        ) : (
          <BannerAction shortcut={SHORTCUTS.triageSnooze} onClick={action('snooze')}>
            <AlarmClock /> Snooze
          </BannerAction>
        )}
        <BannerAction shortcut={SHORTCUTS.triageRoute} onClick={action('route')}>
          <Split /> Route
        </BannerAction>
      </div>
      <TriageSuggestions issue={issue} />
    </div>
  );
}

/**
 * A language model's suggestions for this triage issue (services/triage-suggestions.ts): the team for
 * an unrouted issue, labels, likely duplicates — each one click, through the ordinary actions. Never
 * blocks the banner; shows nothing at all when suggestions are unavailable (no model, or off).
 */
function TriageSuggestions({
  issue,
}: {
  issue: {
    id: string;
    identifier: string;
    team: { kind: 'team' | 'intake' };
    labels: { name: string }[];
  };
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const refresh = useTriageRefresh();
  const trpcClient = useTRPCClient();
  const suggestionsQuery = trpc.triage.suggestions.queryOptions(
    { ref: issue.id },
    // Cached server-side per issue version; a mutation anywhere invalidates `triage.*`, which
    // refetches cheaply. A slow local model must not be retried by the client.
    { staleTime: Infinity, retry: false },
  );
  const { data, isPending } = useQuery(suggestionsQuery);
  // Retry is one request that asks the server to recompute a failure, written into the ordinary
  // query: a `refresh` key of its own would stay active, and every later invalidation would call
  // the model again.
  const [retrying, setRetrying] = useState(false);
  const retry = async () => {
    setRetrying(true);
    try {
      const next = await trpcClient.triage.suggestions.query({ ref: issue.id, refresh: true });
      queryClient.setQueryData(suggestionsQuery.queryKey, next);
    } catch {
      // Shown as the same failure; the next retry tries again.
    } finally {
      setRetrying(false);
    }
  };
  const done = () =>
    Promise.all([refresh(), queryClient.invalidateQueries(trpc.triage.suggestions.pathFilter())]);
  const options = { onSuccess: done };
  const route = useMutation(
    trpc.triage.route.mutationOptions({ meta: { errorToast: "Couldn't route it" }, ...options }),
  );
  const label = useMutation(
    trpc.issue.update.mutationOptions({
      meta: { errorToast: "Couldn't add the label" },
      ...options,
    }),
  );
  const duplicate = useMutation(
    trpc.issue.addRelation.mutationOptions({
      meta: { errorToast: "Couldn't mark it as a duplicate" },
      ...options,
    }),
  );
  const dismiss = useMutation(
    trpc.triage.dismissSuggestions.mutationOptions({
      meta: { errorToast: "Couldn't dismiss the suggestions" },
      onSuccess: () => queryClient.invalidateQueries(trpc.triage.suggestions.pathFilter()),
    }),
  );
  const busy = route.isPending || label.isPending || duplicate.isPending;

  if (isPending || retrying) {
    return (
      <div className="flex basis-full items-center gap-2 border-t border-border pt-2 text-xs text-muted-foreground">
        <Sparkles className="size-3.5 shrink-0" />
        <Loading className="p-0 text-xs" />
        <span className="sr-only">Thinking of suggestions</span>
      </div>
    );
  }
  if (!data?.available) return null;
  if (data.status === 'failed') {
    return (
      <div className="flex basis-full items-center gap-2 border-t border-border pt-2 text-xs text-muted-foreground">
        <Sparkles className="size-3.5 shrink-0" />
        <span className="flex-1">Couldn't make suggestions.</span>
        <Button size="xs" variant="ghost" onClick={() => void retry()}>
          <RotateCw /> Retry
        </Button>
      </div>
    );
  }
  const { team, labels, duplicates } = data;
  if (!team && !labels.length && !duplicates.length) return null;
  return (
    <div className="flex basis-full flex-wrap items-center gap-1 border-t border-border pt-2">
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="mr-1 flex items-center gap-1 text-xs text-muted-foreground">
            <Sparkles className="size-3.5" /> Suggested
          </span>
        </TooltipTrigger>
        <TooltipContent>
          Suggestions from the model. Nothing changes until you click one.
        </TooltipContent>
      </Tooltip>
      {team && (
        <SuggestionChip
          reason={team.reason}
          disabled={busy}
          onClick={() => route.mutate({ ref: issue.id, teamKey: team.key })}
        >
          <Split /> Route to {team.name}
        </SuggestionChip>
      )}
      {labels.map((l) => (
        <SuggestionChip
          key={l.name}
          // An unrouted issue has no team to hold the label: it goes to the suggested team with it
          // (a team move into that team's triage, like a route; its rules run).
          reason={
            issue.team.kind === 'intake' && team
              ? `Routes it to ${team.name} with this label. ${l.reason}`
              : l.reason
          }
          disabled={busy}
          onClick={() =>
            label.mutate({
              ref: issue.id,
              patch: {
                labels: [...issue.labels.map((x) => x.name), l.name],
                ...(issue.team.kind === 'intake' && team ? { teamKey: team.key } : {}),
              },
            })
          }
        >
          <Plus /> {l.name}
        </SuggestionChip>
      ))}
      {duplicates.map((d) => (
        <SuggestionChip
          key={d.issueId}
          reason={`${d.identifier} ${d.title}: ${d.reason}`}
          disabled={busy}
          onClick={() =>
            duplicate.mutate(
              { ref: issue.id, kind: 'duplicateOf', otherRef: d.issueId },
              {
                onSuccess: () =>
                  toast(`${issue.identifier} marked as a duplicate of ${d.identifier}`),
              },
            )
          }
        >
          <Copy /> Duplicate of {d.identifier}?
        </SuggestionChip>
      ))}
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label="Dismiss suggestions"
            className="ml-auto text-muted-foreground"
            disabled={dismiss.isPending}
            onClick={() => dismiss.mutate({ ref: issue.id })}
          >
            <X />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Dismiss suggestions</TooltipContent>
      </Tooltip>
    </div>
  );
}

function SuggestionChip({
  reason,
  disabled,
  onClick,
  children,
}: {
  reason: string;
  disabled: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button size="xs" variant="secondary" disabled={disabled} onClick={onClick}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent className="max-w-72">{reason}</TooltipContent>
    </Tooltip>
  );
}

function BannerAction({
  shortcut,
  onClick,
  children,
}: {
  shortcut: Shortcut;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button size="sm" variant="outline" onClick={onClick}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        {shortcut.label} <ShortcutKeys shortcut={shortcut} />
      </TooltipContent>
    </Tooltip>
  );
}
