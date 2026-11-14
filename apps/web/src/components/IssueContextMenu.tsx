import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlarmClock,
  Box,
  CalendarDays,
  Copy,
  ExternalLink,
  Flag,
  Star,
  StarOff,
  Tag,
  Trash2,
  Users,
} from 'lucide-react';
import { useRef, useState, type ReactElement } from 'react';
import {
  ContextMenu,
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { addDays, formatMonthDay, fromISODate, todayISO } from '../lib/dates';
import { PRIORITIES } from '../lib/meta';
import { useFavoriteToggle } from '../lib/favorites';
import { formatReminder, reminderPresets } from '../lib/reminders';
import { useTabs } from '../lib/tabs';
import { toast } from '../lib/toast';
import { useTRPC, useTRPCClient, type IssueListItem, type RouterInputs } from '../lib/trpc';
import { useIsPhone } from '../lib/useViewport';
import { AssigneeIcon } from './AssigneeIcon';
import { PriorityIcon, StatusIcon } from './Icons';
import { openRelationDialog, RELATION_KINDS, type RelationKind } from './IssueRelations';
import { LabelDot } from './Labels';
import { ShortcutKeys } from './ShortcutKeys';
import { TeamIcon } from './TeamIcon';

type Patch = RouterInputs['issue']['update']['patch'];

/**
 * Linear's right-click menu on an issue (list rows, week-board cards): status, priority, due date,
 * labels, project, team, reminder, copy, open in a new tab, delete. `children` is the row: one
 * element that forwards its props and ref to a DOM node (`ContextMenuTrigger asChild`).
 *
 * The menu's content (and its queries) only exists while it is open, so a list pays nothing per row.
 * Its mutations put their follow-ups in the mutation options, not in `mutate()`'s callbacks: picking
 * an item closes the menu and unmounts it, and `mutate()`'s callbacks don't run after that.
 *
 * Mouse only. Off on phones, and a touch long press never opens it (on a tablet too): on the week
 * board and month grid a press held still starts a drag at 250ms, and Radix's 700ms long-press timer
 * would then open the (modal) menu mid-drag.
 */
export function IssueContextMenu({
  issue,
  children,
}: {
  issue: IssueListItem;
  children: ReactElement;
}) {
  const phone = useIsPhone();
  // "Mark as …" opens its dialog once the menu has closed (its focus return would dismiss it).
  const relationNext = useRef<RelationKind | null>(null);
  return (
    <ContextMenu>
      <ContextMenuTrigger
        asChild
        disabled={phone}
        // Radix skips its long-press handling when this handler has prevented the default.
        onPointerDown={(e) => e.pointerType !== 'mouse' && e.preventDefault()}
      >
        {children}
      </ContextMenuTrigger>
      {/* React events bubble through the portal to the row: a press in the menu must not reach a
          board card's drag sensors. */}
      <ContextMenuContent
        onMouseDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        onCloseAutoFocus={(e) => {
          if (!relationNext.current) return;
          e.preventDefault();
          openRelationDialog(issue, relationNext.current, { announce: true });
          relationNext.current = null;
        }}
      >
        <IssueMenuItems issue={issue} onMarkAs={(kind) => (relationNext.current = kind)} />
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** Next Monday (a week from today when today is Monday). */
function nextMonday(today: string) {
  const day = fromISODate(today).getDay();
  return addDays(today, (8 - day) % 7 || 7);
}

/**
 * Label writes per issue, one at a time. Each replaces the whole set, so two in flight could
 * commit out of order and the older set would win; queued, the last toggle is the last write.
 */
const labelQueue = new Map<string, Promise<unknown>>();
export function queueLabels(issueId: string, write: () => Promise<unknown>) {
  const next = (labelQueue.get(issueId) ?? Promise.resolve())
    // A failed write has already toasted (the mutation's meta); the next one still goes.
    .then(write)
    .catch(() => {})
    .finally(() => {
      if (labelQueue.get(issueId) === next) labelQueue.delete(issueId);
    });
  labelQueue.set(issueId, next);
}

function IssueMenuItems({
  issue,
  onMarkAs,
}: {
  issue: IssueListItem;
  onMarkAs: (kind: RelationKind) => void;
}) {
  const trpc = useTRPC();
  const client = useTRPCClient();
  const queryClient = useQueryClient();
  const { openTab } = useTabs();
  const favorite = useFavoriteToggle('issue', issue.id);

  const states = useQuery(
    trpc.state.list.queryOptions({ teamId: issue.teamId }, { staleTime: 60_000 }),
  );
  const labels = useQuery(
    trpc.label.list.queryOptions({ teamId: issue.teamId }, { staleTime: 60_000 }),
  );
  const assignees = useQuery(trpc.assignee.list.queryOptions(undefined, { staleTime: 30_000 }));
  const projects = useQuery(trpc.project.list.queryOptions(undefined, { staleTime: 60_000 }));
  const teams = useQuery(trpc.team.list.queryOptions());

  // Milestone progress counts issues, the inbox shows identifiers: any change can move either.
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries(trpc.issue.pathFilter()),
      queryClient.invalidateQueries(trpc.milestone.pathFilter()),
      queryClient.invalidateQueries(trpc.inbox.pathFilter()),
    ]);
  const update = useMutation(
    trpc.issue.update.mutationOptions({
      meta: { errorToast: "Couldn't update issue" },
      onSuccess: refresh,
    }),
  );
  const move = useMutation(
    trpc.issue.update.mutationOptions({
      meta: { errorToast: "Couldn't move the issue" },
      onSuccess: (moved) => {
        toast.success(`Moved to ${moved.team.name}`, { description: `Now ${moved.identifier}` });
        return refresh();
      },
    }),
  );
  const remind = useMutation(
    trpc.reminder.set.mutationOptions({
      meta: { errorToast: "Couldn't set the reminder" },
      onSuccess: (r) => {
        toast.success('Reminder set', {
          description: `You will receive a reminder on ${formatReminder(r.remindAt)}`,
        });
        return refresh();
      },
    }),
  );
  const remove = useMutation(
    trpc.issue.delete.mutationOptions({
      meta: { errorToast: "Couldn't delete the issue" },
      onSuccess: () => {
        // The menu is gone by the time Undo is clicked, so it goes through the plain client.
        toast(`${issue.identifier} moved to the trash`, {
          action: {
            label: 'Undo',
            onClick: () =>
              void client.issue.restore
                .mutate({ ref: issue.id })
                .then(refresh, (error) =>
                  toast.error("Couldn't restore the issue", { description: String(error) }),
                ),
          },
        });
        return refresh();
      },
    }),
  );

  const patch = (p: Patch) => update.mutate({ ref: issue.id, patch: p });

  // Toggling several labels in one go: each toggle builds on the last, not on the stale row.
  const [labelNames, setLabelNames] = useState(() => issue.labels.map((l) => l.name));
  const hasLabel = (name: string) => labelNames.some((n) => n.toLowerCase() === name.toLowerCase());
  const toggleLabel = (name: string) => {
    const next = hasLabel(name)
      ? labelNames.filter((n) => n.toLowerCase() !== name.toLowerCase())
      : [...labelNames, name];
    setLabelNames(next);
    queueLabels(issue.id, () => update.mutateAsync({ ref: issue.id, patch: { labels: next } }));
  };
  const labelOptions = [
    ...issue.labels.filter(
      (l) => !labels.data?.some((k) => k.name.toLowerCase() === l.name.toLowerCase()),
    ),
    ...(labels.data ?? []),
  ];

  const today = todayISO();
  const dueOptions = [
    { label: 'Today', date: today },
    { label: 'Tomorrow', date: addDays(today, 1) },
    { label: 'Next Monday', date: nextMonday(today) },
    { label: 'In one week', date: addDays(today, 7) },
  ];

  const url = `${window.location.origin}/issue/${issue.identifier}`;
  const copy = (text: string, what: string) =>
    navigator.clipboard.writeText(text).then(
      () => toast(`Copied ${what}`),
      () => toast.error(`Couldn't copy ${what}`),
    );

  return (
    <>
      <ContextMenuSub>
        <ContextMenuSubTrigger>
          <StatusIcon type={issue.state.type} /> Status
          <ContextMenuShortcut>S</ContextMenuShortcut>
        </ContextMenuSubTrigger>
        <ContextMenuSubContent>
          <ContextMenuRadioGroup
            value={issue.stateId}
            onValueChange={(stateId) => patch({ stateId })}
          >
            {(states.data ?? [issue.state]).map((s) => (
              <ContextMenuRadioItem key={s.id} value={s.id}>
                <StatusIcon type={s.type} /> {s.name}
              </ContextMenuRadioItem>
            ))}
          </ContextMenuRadioGroup>
        </ContextMenuSubContent>
      </ContextMenuSub>

      <ContextMenuSub>
        <ContextMenuSubTrigger>
          <PriorityIcon priority={issue.priority} /> Priority
          <ContextMenuShortcut>P</ContextMenuShortcut>
        </ContextMenuSubTrigger>
        <ContextMenuSubContent>
          <ContextMenuRadioGroup
            value={String(issue.priority)}
            onValueChange={(v) => patch({ priority: Number(v) })}
          >
            {PRIORITIES.map((p) => (
              <ContextMenuRadioItem key={p.value} value={String(p.value)}>
                <PriorityIcon priority={p.value} /> {p.label}
              </ContextMenuRadioItem>
            ))}
          </ContextMenuRadioGroup>
        </ContextMenuSubContent>
      </ContextMenuSub>

      <ContextMenuSub>
        <ContextMenuSubTrigger>
          <AssigneeIcon kind={issue.assignee?.kind ?? null} id={issue.assignee?.id} /> Assignee
          <ContextMenuShortcut>A</ContextMenuShortcut>
        </ContextMenuSubTrigger>
        <ContextMenuSubContent>
          <ContextMenuRadioGroup
            value={issue.assignee?.id ?? ''}
            onValueChange={(id) => {
              const picked = assignees.data?.find((a) => a.id === id);
              patch({ assignee: picked ? (picked.kind === 'owner' ? 'me' : picked.name) : null });
            }}
          >
            <ContextMenuRadioItem value="">
              <AssigneeIcon kind={null} /> No assignee
            </ContextMenuRadioItem>
            {(assignees.data ?? []).map((a) => (
              <ContextMenuRadioItem key={a.id} value={a.id}>
                <AssigneeIcon kind={a.kind} id={a.id} /> {a.name}
              </ContextMenuRadioItem>
            ))}
          </ContextMenuRadioGroup>
        </ContextMenuSubContent>
      </ContextMenuSub>

      <ContextMenuSub>
        <ContextMenuSubTrigger>
          <CalendarDays /> Due date
        </ContextMenuSubTrigger>
        <ContextMenuSubContent>
          {dueOptions.map((o) => (
            <ContextMenuItem key={o.label} onSelect={() => patch({ dueDate: o.date })}>
              {o.label}
              <ContextMenuShortcut className="tracking-normal">
                {formatMonthDay(o.date)}
              </ContextMenuShortcut>
            </ContextMenuItem>
          ))}
          {issue.dueDate && (
            <>
              <ContextMenuSeparator />
              {/* A time only means something alongside a date. */}
              <ContextMenuItem onSelect={() => patch({ dueDate: null, dueTime: null })}>
                Remove due date
              </ContextMenuItem>
            </>
          )}
        </ContextMenuSubContent>
      </ContextMenuSub>

      <ContextMenuSub>
        <ContextMenuSubTrigger>
          <Tag /> Labels
        </ContextMenuSubTrigger>
        <ContextMenuSubContent>
          {labelOptions.length === 0 && (
            <ContextMenuItem disabled>
              {labels.isPending ? 'Loading…' : 'No labels'}
            </ContextMenuItem>
          )}
          {labelOptions.map((l) => (
            <ContextMenuCheckboxItem
              key={l.name}
              checked={hasLabel(l.name)}
              // A set, not one value: stay open for the next one.
              onSelect={(e) => e.preventDefault()}
              onCheckedChange={() => toggleLabel(l.name)}
            >
              <LabelDot color={l.color ?? undefined} /> {l.name}
            </ContextMenuCheckboxItem>
          ))}
        </ContextMenuSubContent>
      </ContextMenuSub>

      <ContextMenuSub>
        <ContextMenuSubTrigger>
          <Box /> Project
        </ContextMenuSubTrigger>
        <ContextMenuSubContent>
          <ContextMenuRadioGroup
            value={issue.projectId ?? ''}
            onValueChange={(projectId) => patch({ projectId: projectId || null })}
          >
            <ContextMenuRadioItem value="">
              <Box /> No project
            </ContextMenuRadioItem>
            {(projects.data ?? []).map((p) => (
              <ContextMenuRadioItem key={p.id} value={p.id}>
                <Box /> {p.name}
              </ContextMenuRadioItem>
            ))}
          </ContextMenuRadioGroup>
        </ContextMenuSubContent>
      </ContextMenuSub>

      <ContextMenuSeparator />

      <ContextMenuSub>
        <ContextMenuSubTrigger>
          <Users /> Move to team
        </ContextMenuSubTrigger>
        <ContextMenuSubContent>
          <ContextMenuRadioGroup
            value={issue.teamId}
            onValueChange={(teamId) =>
              teamId !== issue.teamId && move.mutate({ ref: issue.id, patch: { teamId } })
            }
          >
            {(teams.data ?? []).map((t) => (
              <ContextMenuRadioItem
                key={t.id}
                value={t.id}
                style={{ paddingLeft: `${0.375 + t.depth * 0.75}rem` }}
              >
                <TeamIcon icon={t.icon} teamKey={t.key} className="size-3.5 text-[9px]" /> {t.name}
              </ContextMenuRadioItem>
            ))}
          </ContextMenuRadioGroup>
        </ContextMenuSubContent>
      </ContextMenuSub>

      <ContextMenuSub>
        <ContextMenuSubTrigger>
          <Flag /> Mark as
        </ContextMenuSubTrigger>
        <ContextMenuSubContent>
          {RELATION_KINDS.map(({ kind, label, Icon, shortcut }) => (
            <ContextMenuItem key={kind} onSelect={() => onMarkAs(kind)}>
              <Icon /> {label}
              <ShortcutKeys shortcut={shortcut} className="pl-4" />
            </ContextMenuItem>
          ))}
        </ContextMenuSubContent>
      </ContextMenuSub>

      <ContextMenuSub>
        <ContextMenuSubTrigger>
          <AlarmClock /> Remind me
        </ContextMenuSubTrigger>
        <ContextMenuSubContent>
          {reminderPresets(new Date()).map((p) => (
            <ContextMenuItem
              key={p.label}
              onSelect={() => remind.mutate({ ref: issue.id, remindAt: p.at.toISOString() })}
            >
              {p.label}
            </ContextMenuItem>
          ))}
        </ContextMenuSubContent>
      </ContextMenuSub>

      <ContextMenuSeparator />

      <ContextMenuSub>
        <ContextMenuSubTrigger>
          <Copy /> Copy
        </ContextMenuSubTrigger>
        <ContextMenuSubContent>
          <ContextMenuItem onSelect={() => copy(issue.identifier, 'ID')}>Copy ID</ContextMenuItem>
          <ContextMenuItem onSelect={() => copy(url, 'link')}>Copy link</ContextMenuItem>
          <ContextMenuItem onSelect={() => copy(issue.title, 'title')}>Copy title</ContextMenuItem>
          <ContextMenuItem
            onSelect={() => copy(`[${issue.identifier} ${issue.title}](${url})`, 'as Markdown')}
          >
            Copy as Markdown link
          </ContextMenuItem>
        </ContextMenuSubContent>
      </ContextMenuSub>

      <ContextMenuItem onSelect={favorite.toggle}>
        {favorite.favorited ? <StarOff /> : <Star />} {favorite.label}
      </ContextMenuItem>

      <ContextMenuItem onSelect={() => openTab(`/issue/${issue.identifier}`)}>
        <ExternalLink /> Open in new tab
      </ContextMenuItem>

      <ContextMenuSeparator />

      <ContextMenuItem variant="destructive" onSelect={() => remove.mutate({ ref: issue.id })}>
        <Trash2 /> Delete
      </ContextMenuItem>
    </>
  );
}
