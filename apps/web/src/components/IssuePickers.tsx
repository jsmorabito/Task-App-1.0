import { useQuery, useQueryClient, type DataTag, type QueryKey } from '@tanstack/react-query';
import { Box, Target } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import {
  INITIATIVE_STATUSES,
  PRIORITIES,
  PROJECT_HEALTHS,
  PROJECT_STATUSES,
  type InitiativeStatus,
  type ProjectHealth,
  type ProjectStatus,
  type StateType,
} from '../lib/meta';
import { SESSION_KEY, type SessionInfo } from '../lib/auth';
import { useTRPC } from '../lib/trpc';
import {
  HealthIcon,
  InitiativeStatusIcon,
  MilestoneIcon,
  PriorityIcon,
  ProjectStatusIcon,
  StatusIcon,
} from './Icons';
import { AssigneeIcon, type AssigneeKind } from './AssigneeIcon';
import { Picker, PickerField, type PickerOption } from './Picker';
import { TeamIcon } from './TeamIcon';

/**
 * `field`: a full-width button with the label, for forms. `icon`: just the icon, for list rows.
 * `chip`: a pill, for the phone issue page.
 */
type Variant = 'icon' | 'field' | 'chip';

type OpenProps = {
  /** Controlled mode, so a keyboard shortcut can open the picker. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Shown in the icon variant's tooltip, e.g. "P". */
  shortcut?: string;
};

const PRIORITY_OPTIONS: PickerOption<number>[] = PRIORITIES.map((p) => ({
  value: p.value,
  label: p.label,
  icon: <PriorityIcon priority={p.value} />,
}));

export function PriorityPicker({
  value,
  onChange,
  variant = 'field',
  open,
  onOpenChange,
  shortcut,
}: {
  value: number;
  onChange: (priority: number) => void;
  variant?: Variant;
} & OpenProps) {
  return (
    <PickerField
      variant={variant}
      label="Priority"
      value={value}
      options={PRIORITY_OPTIONS}
      onChange={onChange}
      placeholder="Set priority…"
      open={open}
      onOpenChange={onOpenChange}
      shortcut={shortcut}
    />
  );
}

type DataOf<O> = O extends { queryKey: DataTag<QueryKey, infer D, unknown> } ? D : never;

/**
 * A list fetched lazily by a picker: nothing until `want()` is called (when it opens) or `open` is
 * true, then on every open, so a row that was created elsewhere shows up — `fetchQuery` only hits
 * the network when the cache entry is stale or invalidated. Imperative rather than `useQuery`: a
 * list has a picker on every row, and an observer per row would all be notified on each update.
 * Starts from whatever another row already cached.
 */
function useListOnOpen<O extends { queryKey: DataTag<QueryKey, unknown, unknown> }>(
  options: () => O,
  open?: boolean,
): [DataOf<O> | undefined, () => void] {
  const queryClient = useQueryClient();
  const [data, setData] = useState(
    () => queryClient.getQueryData(options().queryKey) as DataOf<O> | undefined,
  );
  const [opens, setOpens] = useState(0);
  useEffect(() => {
    if (!opens && !open) return;
    let stale = false;
    // tRPC's options carry its own error type, which `fetchQuery`'s signature doesn't take.
    queryClient.fetchQuery(options() as never).then(
      (next) => !stale && setData(next as DataOf<O>),
      () => {},
    );
    return () => {
      stale = true;
    };
    // `options` is rebuilt every render and only closes over stable things.
  }, [opens, open, queryClient]);
  return [data, () => setOpens((n) => n + 1)];
}

/**
 * Who the issue is assigned to: no one, you ("Me") or an agent. The list is app-wide and short, so
 * it's fetched on open (like `ProjectPicker`), and `onChange` hands back the assignee's id (never the
 * name: a cached one may be out of date, and the API makes an agent of an unknown name) or null to
 * unassign. Agents are added in Settings or by assigning to a new
 * name over MCP.
 */
export function AssigneePicker({
  assignee,
  onChange,
  variant = 'field',
  open,
  onOpenChange: onOpenChangeProp,
  shortcut,
}: {
  assignee: { id: string; name: string; kind: AssigneeKind } | null;
  onChange: (
    assignee: string | null,
    picked: { id: string; name: string; kind: AssigneeKind } | null,
  ) => void;
  variant?: Variant;
} & OpenProps) {
  const trpc = useTRPC();
  const [list, wantList] = useListOnOpen(
    () => trpc.assignee.list.queryOptions(undefined, { staleTime: 30_000 }),
    open,
  );

  // Read, not observed: a list has this picker on every row.
  const myName = useQueryClient().getQueryData<SessionInfo>(SESSION_KEY)?.user?.name;

  const none: PickerOption<string> = {
    value: '',
    label: 'No assignee',
    icon: <AssigneeIcon kind={null} />,
  };
  const current: PickerOption<string> = assignee
    ? {
        value: assignee.id,
        label: assignee.name,
        icon: <AssigneeIcon kind={assignee.kind} id={assignee.id} />,
      }
    : none;
  const options: PickerOption<string>[] = [
    none,
    ...(list ?? []).map((a) => ({
      value: a.id,
      label: a.name,
      icon: <AssigneeIcon kind={a.kind} id={a.id} />,
      keywords: [a.name, a.kind === 'agent' ? 'agent' : a.name === myName ? 'me' : 'person'],
    })),
  ];

  return (
    <PickerField
      variant={variant}
      label="Assignee"
      value={assignee?.id ?? ''}
      options={options}
      fallback={current}
      onChange={(id) => {
        const picked = (list ?? []).find((a) => a.id === id);
        onChange(picked?.id ?? null, picked ?? null);
      }}
      placeholder="Assign to…"
      searchable
      open={open}
      onOpenChange={(next) => {
        if (next) wantList();
        onOpenChangeProp?.(next);
      }}
      shortcut={shortcut}
    />
  );
}

/**
 * Statuses are per team, so the list is fetched (once, then cached) the first time the picker is
 * opened. It is fetched imperatively rather than with `useQuery`: a list has a picker on every
 * row, and an observer per row would all be notified on each update to the same cache entry.
 */
export function StatusPicker({
  teamId,
  stateId,
  state,
  onChange,
  variant = 'field',
  open,
  onOpenChange: onOpenChangeProp,
  shortcut,
}: {
  teamId: string;
  stateId: string;
  state: { name: string; type: StateType };
  onChange: (stateId: string) => void;
  variant?: Variant;
} & OpenProps) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const statesQuery = () => trpc.state.list.queryOptions({ teamId }, { staleTime: 60_000 });

  // Start from whatever another row of the same team already fetched.
  const [states, setStates] = useState(() => queryClient.getQueryData(statesQuery().queryKey));
  const [wanted, setWanted] = useState(false);

  useEffect(() => {
    if (!wanted && !open) return;
    let stale = false;
    queryClient.fetchQuery(statesQuery()).then(
      (data) => !stale && setStates(data),
      // On failure the list stays at the current status only; the mutation would fail anyway.
      () => {},
    );
    return () => {
      stale = true;
    };
    // `statesQuery` is rebuilt every render; `teamId` is all it depends on.
  }, [wanted, open, teamId, queryClient]);

  const current: PickerOption<string> = {
    value: stateId,
    label: state.name,
    icon: <StatusIcon type={state.type} />,
  };
  // Until the team's statuses arrive, the list is just the current one.
  const options = states
    ? states.map((s) => ({ value: s.id, label: s.name, icon: <StatusIcon type={s.type} /> }))
    : [current];

  return (
    <PickerField
      variant={variant}
      label="Status"
      value={stateId}
      options={options}
      fallback={current}
      onChange={onChange}
      placeholder="Change status…"
      open={open}
      onOpenChange={(next) => {
        if (next) setWanted(true);
        onOpenChangeProp?.(next);
      }}
      shortcut={shortcut}
    />
  );
}

/**
 * The project an issue belongs to, or none (`''`). Projects aren't per-team, but the fetch is still
 * lazy and shared across mounts like `StatusPicker`'s, so this is cheap to reuse anywhere an issue
 * is rendered (e.g. a future per-row project column), not just the one place it's used today.
 */
export function ProjectPicker({
  projectId,
  project,
  onChange,
  variant = 'field',
  open,
  onOpenChange: onOpenChangeProp,
  shortcut,
}: {
  projectId: string;
  project: { id: string; name: string } | null;
  onChange: (projectId: string) => void;
  variant?: Variant;
} & OpenProps) {
  const trpc = useTRPC();
  const [projects, wantList] = useListOnOpen(
    () => trpc.project.list.queryOptions(undefined, { staleTime: 60_000 }),
    open,
  );

  const current: PickerOption<string> = {
    value: projectId,
    label: project?.name ?? 'No project',
    icon: <Box size={14} />,
  };
  const options: PickerOption<string>[] = [
    { value: '', label: 'No project', icon: <Box size={14} /> },
    ...(projects ?? []).map((p) => ({ value: p.id, label: p.name, icon: <Box size={14} /> })),
  ];

  return (
    <PickerField
      variant={variant}
      label="Project"
      value={projectId}
      options={options}
      fallback={current}
      onChange={onChange}
      placeholder="Set project…"
      searchable
      open={open}
      onOpenChange={(next) => {
        if (next) wantList();
        onOpenChangeProp?.(next);
      }}
      shortcut={shortcut}
    />
  );
}

/**
 * The milestone of an issue within its project, or none (`''`). Only meaningful when the issue has
 * a project; the milestones are fetched per project on open, like `StatusPicker` does per team.
 */
export function MilestonePicker({
  projectId,
  milestoneId,
  milestone,
  onChange,
  variant = 'field',
  open,
  onOpenChange: onOpenChangeProp,
  shortcut,
}: {
  projectId: string;
  milestoneId: string;
  milestone: { id: string; name: string } | null;
  onChange: (milestoneId: string) => void;
  variant?: Variant;
} & OpenProps) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const milestonesQuery = () =>
    trpc.milestone.list.queryOptions({ projectId }, { staleTime: 60_000 });

  const [milestones, setMilestones] = useState(() =>
    queryClient.getQueryData(milestonesQuery().queryKey),
  );
  // Every open refetches if stale or invalidated, so a milestone added on the project page shows up.
  const [openCount, setOpenCount] = useState(0);

  useEffect(() => {
    if (!openCount && !open) return;
    let stale = false;
    queryClient.fetchQuery(milestonesQuery()).then(
      (data) => !stale && setMilestones(data),
      () => {},
    );
    return () => {
      stale = true;
    };
    // `milestonesQuery` is rebuilt every render; `projectId` is all it depends on.
  }, [openCount, open, projectId, queryClient]);

  const current: PickerOption<string> = {
    value: milestoneId,
    label: milestone?.name ?? 'No milestone',
    icon: <MilestoneIcon />,
  };
  const options: PickerOption<string>[] = [
    { value: '', label: 'No milestone', icon: <MilestoneIcon /> },
    ...(milestones ?? []).map((m) => ({
      value: m.id,
      label: m.name,
      icon: <MilestoneIcon progress={m.progress} />,
    })),
  ];

  return (
    <PickerField
      variant={variant}
      label="Milestone"
      value={milestoneId}
      options={options}
      fallback={current}
      onChange={onChange}
      placeholder="Set milestone…"
      searchable
      open={open}
      onOpenChange={(next) => {
        if (next) setOpenCount((n) => n + 1);
        onOpenChangeProp?.(next);
      }}
      shortcut={shortcut}
    />
  );
}

const PROJECT_STATUS_OPTIONS: PickerOption<ProjectStatus>[] = PROJECT_STATUSES.map((s) => ({
  value: s.value,
  label: s.label,
  icon: <ProjectStatusIcon status={s.value} />,
}));

/** A project's own status (planned/started/paused/completed/canceled) — a static enum, unlike the
 * per-team workflow states `StatusPicker` fetches. */
export function ProjectStatusPicker({
  value,
  onChange,
  variant = 'field',
  open,
  onOpenChange,
  shortcut,
}: {
  value: ProjectStatus;
  onChange: (status: ProjectStatus) => void;
  variant?: Variant;
} & OpenProps) {
  return (
    <PickerField
      variant={variant}
      label="Status"
      value={value}
      options={PROJECT_STATUS_OPTIONS}
      onChange={onChange}
      placeholder="Change status…"
      open={open}
      onOpenChange={onOpenChange}
      shortcut={shortcut}
    />
  );
}

const PROJECT_HEALTH_OPTIONS: PickerOption<ProjectHealth>[] = PROJECT_HEALTHS.map((h) => ({
  value: h.value,
  label: h.label,
  icon: <HealthIcon health={h.value} />,
}));

/** The health of a project update (on track / at risk / off track). */
export function ProjectHealthPicker({
  value,
  onChange,
  variant = 'field',
}: {
  value: ProjectHealth;
  onChange: (health: ProjectHealth) => void;
  variant?: Variant;
}) {
  return (
    <PickerField
      variant={variant}
      label="Health"
      value={value}
      options={PROJECT_HEALTH_OPTIONS}
      onChange={onChange}
      placeholder="Set health…"
    />
  );
}

const INITIATIVE_STATUS_OPTIONS: PickerOption<InitiativeStatus>[] = INITIATIVE_STATUSES.map(
  (s) => ({
    value: s.value,
    label: s.label,
    icon: <InitiativeStatusIcon status={s.value} />,
  }),
);

/** An initiative's status (proposed/planned/active/completed/canceled). */
export function InitiativeStatusPicker({
  value,
  onChange,
  variant = 'field',
}: {
  value: InitiativeStatus;
  onChange: (status: InitiativeStatus) => void;
  variant?: Variant;
}) {
  return (
    <PickerField
      variant={variant}
      label="Status"
      value={value}
      options={INITIATIVE_STATUS_OPTIONS}
      onChange={onChange}
      placeholder="Change status…"
    />
  );
}

/**
 * A team, or none (`''`), in tree order with sub-teams indented. `team` is the fallback shown before
 * the list loads. One per page, so a plain `useQuery` (unlike the per-row `StatusPicker`).
 */
export function TeamPicker({
  teamId,
  team,
  onChange,
  variant = 'field',
}: {
  teamId: string;
  team: { id: string; key: string; name: string; icon: string | null } | null;
  onChange: (teamId: string) => void;
  variant?: Variant;
}) {
  const trpc = useTRPC();
  const { data: teams } = useQuery(trpc.team.list.queryOptions());
  const icon = (t: { key: string; icon: string | null }) => (
    <TeamIcon icon={t.icon} teamKey={t.key} className="size-3.5 text-[9px]" />
  );
  const none: PickerOption<string> = { value: '', label: 'No team', icon: <Box size={14} /> };
  const options: PickerOption<string>[] = [
    none,
    ...(teams ?? []).map((t) => ({
      value: t.id,
      label: t.name,
      keywords: [t.key],
      icon: icon(t),
      indent: t.depth,
    })),
  ];
  return (
    <PickerField
      variant={variant}
      label="Team"
      value={teamId}
      options={options}
      fallback={team ? { value: team.id, label: team.name, icon: icon(team) } : none}
      onChange={onChange}
      placeholder="Set team…"
      searchable
    />
  );
}

/**
 * "Move to team…", opened from an issue's "…" menu (so it is controlled, and its trigger is an
 * invisible anchor: put it in a `relative` box where the popover should hang from). Lists every
 * team in tree order, the issue's own checked.
 */
export function MoveToTeamPicker({
  teamId,
  open,
  onOpenChange,
  onChange,
}: {
  teamId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChange: (teamId: string) => void;
}) {
  const trpc = useTRPC();
  const { data: teams } = useQuery(trpc.team.list.queryOptions());
  const options: PickerOption<string>[] = (teams ?? []).map((t) => ({
    value: t.id,
    label: t.name,
    keywords: [t.key],
    icon: <TeamIcon icon={t.icon} teamKey={t.key} className="size-3.5 text-[9px]" />,
    indent: t.depth,
  }));
  return (
    <Picker
      value={teamId}
      options={options}
      onChange={onChange}
      title="Move to team"
      placeholder="Move to team…"
      searchable
      align="end"
      open={open}
      onOpenChange={onOpenChange}
    >
      <span aria-hidden className="pointer-events-none absolute right-0 bottom-0 size-0" />
    </Picker>
  );
}

/**
 * "Add …" pickers: a trigger of the caller's choosing (`children`) that lists items not in
 * `exclude` and calls `onPick`. The list is fetched when first opened.
 */
function AddPicker({
  title,
  placeholder,
  options,
  onPick,
  open,
  onOpenChange,
  children,
}: {
  title: string;
  placeholder: string;
  options: PickerOption<string>[];
  onPick: (id: string) => void;
  open?: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  return (
    <Picker
      value=""
      options={options}
      onChange={(id) => id && onPick(id)}
      title={title}
      placeholder={placeholder}
      searchable
      open={open}
      onOpenChange={onOpenChange}
    >
      {children}
    </Picker>
  );
}

/** Adds a project to something (an initiative): lists the projects not in `exclude`. */
export function AddProjectPicker({
  exclude,
  onPick,
  children,
}: {
  exclude: string[];
  onPick: (projectId: string) => void;
  children: ReactNode;
}) {
  const trpc = useTRPC();
  const [opened, setOpened] = useState(false);
  const { data } = useQuery({ ...trpc.project.list.queryOptions(), enabled: opened });
  const options = (data ?? [])
    .filter((p) => !exclude.includes(p.id))
    .map((p) => ({ value: p.id, label: p.name, icon: <ProjectStatusIcon status={p.status} /> }));
  return (
    <AddPicker
      title="Add project"
      placeholder="Add project…"
      options={options}
      onPick={onPick}
      onOpenChange={(open) => open && setOpened(true)}
    >
      {children}
    </AddPicker>
  );
}

/** Adds something (a project) to an initiative: lists the initiatives not in `exclude`. */
export function AddInitiativePicker({
  exclude,
  onPick,
  open,
  onOpenChange,
  children,
}: {
  exclude: string[];
  onPick: (initiativeId: string) => void;
  /** Controlled mode, so a shortcut (P then N) can open it. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
}) {
  const trpc = useTRPC();
  const [opened, setOpened] = useState(false);
  const { data } = useQuery({ ...trpc.initiative.list.queryOptions(), enabled: opened || !!open });
  const options = (data ?? [])
    .filter((i) => !exclude.includes(i.id))
    .map((i) => ({ value: i.id, label: i.name, icon: <Target size={14} /> }));
  return (
    <AddPicker
      title="Add to initiative"
      placeholder="Add to initiative…"
      options={options}
      onPick={onPick}
      open={open}
      onOpenChange={(next) => {
        if (next) setOpened(true);
        onOpenChange?.(next);
      }}
    >
      {children}
    </AddPicker>
  );
}
