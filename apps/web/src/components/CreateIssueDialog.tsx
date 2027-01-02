import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Box, Repeat, Split, X } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { useMatch } from 'react-router';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import type { MarkdownEditorHandle } from '@/components/ui/markdown-editor';
import { todayISO } from '../lib/dates';
import { PRIORITIES, RECURRENCE_UNITS, type RecurrenceUnit } from '../lib/meta';
import { isSubmitChord } from '../lib/shortcuts';
import { toast } from '../lib/toast';
import { useTRPC } from '../lib/trpc';
import { useIsPhone } from '../lib/useViewport';
import { FuzzyDateField } from './FuzzyDateFields';
import { ISSUE_TARGET_RESOLUTIONS } from './FuzzyDatePicker';
import { CreateIssueSheet } from './CreateIssueSheet';
import { toastIssueCreated } from './IssueCreatedToast';
import { MilestoneIcon, PriorityIcon, StatusIcon } from './Icons';
import { InlineMarkdownEditor, InlineTitle } from './InlineField';
import { LabelsField } from './Labels';
import { AddImageButton } from './IssueImage';
import { AssigneePicker, PriorityPicker } from './IssuePickers';
import { PickerField, type PickerOption } from './Picker';
import { TeamIcon } from './TeamIcon';
import { TimeInput } from './TimeInput';

/** The team picker's "No team" choice: the workspace triage (an unrouted issue), while it is on. */
const UNROUTED = '__unrouted__';

const UNIT_OPTIONS: PickerOption<RecurrenceUnit>[] = RECURRENCE_UNITS.map((u) => ({
  value: u.value,
  label: u.label,
}));

export function CreateIssueDialog({
  defaultTeamKey,
  defaultDueDate,
  defaultProjectId,
  defaultMilestoneId,
  onClose,
}: {
  defaultTeamKey?: string;
  /** `YYYY-MM-DD`, e.g. when opened from a day column on the week board. */
  defaultDueDate?: string;
  /** e.g. when opened from a project's own page. */
  defaultProjectId?: string;
  /** Must be a milestone of `defaultProjectId`, e.g. from a milestone group on the project page. */
  defaultMilestoneId?: string;
  onClose: () => void;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { data: teams } = useQuery(trpc.team.list.queryOptions());
  const { data: projects } = useQuery(trpc.project.list.queryOptions());

  const phone = useIsPhone();
  // Created from a Triage page: it starts in triage, like an issue from outside (services/triage.ts),
  // and on the workspace's page with no team (unrouted).
  const onWorkspaceTriage = !!useMatch('/triage/*');
  const inTriage = onWorkspaceTriage || !!useMatch('/team/:teamKey/triage/*');
  const { data: workspace } = useQuery(trpc.triage.workspace.get.queryOptions());
  const intake = workspace?.enabled ? workspace.team : null;
  const [teamKey, setTeamKey] = useState(defaultTeamKey ?? (onWorkspaceTriage ? UNROUTED : ''));
  // '' = the server's default status for the team (its first "backlog" one).
  const [stateId, setStateId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [uploading, setUploading] = useState(false);
  const descriptionRef = useRef<MarkdownEditorHandle>(null);
  const [priority, setPriority] = useState(0);
  const [assignee, setAssignee] = useState<{
    id: string;
    name: string;
    kind: 'person' | 'agent';
  } | null>(null);
  const [dueDate, setDueDate] = useState(defaultDueDate ?? '');
  const [dueTime, setDueTime] = useState('');
  const [targetDate, setTargetDate] = useState<string | null>(null);
  const [projectId, setProjectId] = useState(defaultProjectId ?? '');
  const [milestoneId, setMilestoneId] = useState(defaultMilestoneId ?? '');
  const [labels, setLabels] = useState<string[]>([]);
  // The recurring form's "First due" reuses `dueDate`/`changeDueDate` — the two fields are never
  // shown at once, so one date state serves both, and it keeps toggling recurring on/off from
  // silently dropping whichever date was already entered.
  const [recurring, setRecurring] = useState(false);
  const [intervalCount, setIntervalCount] = useState(1);
  const [intervalUnit, setIntervalUnit] = useState<RecurrenceUnit>('week');
  const { data: milestones } = useQuery(
    trpc.milestone.list.queryOptions({ projectId }, { enabled: !!projectId }),
  );

  // No explicit choice shows the first team in the list, and that is the team sent: `team.list` is
  // in hierarchy order, so it isn't necessarily the server's default (the oldest team).
  const unrouted = teamKey === UNROUTED && !!intake;
  const team = unrouted ? intake : (teams?.find((t) => t.key === teamKey) ?? teams?.[0]);
  const teamValue = unrouted ? UNROUTED : (team?.key ?? '');
  const { data: states } = useQuery(
    trpc.state.list.queryOptions(
      { teamId: team?.id ?? '' },
      { enabled: !!team, staleTime: 60_000 },
    ),
  );
  // What the server picks with no status given (see `triage` below): from a Triage page, Triage.
  const defaultState =
    (inTriage ? states?.find((s) => s.type === 'triage') : undefined) ??
    states?.find((s) => s.type === 'backlog') ??
    states?.[0];

  // A time only means something alongside a date.
  const changeDueDate = (value: string) => {
    setDueDate(value);
    if (!value) setDueTime('');
  };

  // A recurring issue needs a first due date, so start it at today. Left empty, Safari draws
  // today's date in the field anyway, and the disabled "Create" button looks unexplained.
  const toggleRecurring = (on: boolean) => {
    setRecurring(on);
    if (on && !dueDate) setDueDate(todayISO());
  };

  const create = useMutation(
    trpc.issue.create.mutationOptions({
      meta: { errorToast: false }, // shown in the form
      onSuccess: async (issue) => {
        await Promise.all([
          queryClient.invalidateQueries(trpc.issue.pathFilter()),
          queryClient.invalidateQueries(trpc.milestone.pathFilter()),
        ]);
        onClose();
        toastIssueCreated(issue);
      },
    }),
  );

  const createRecurring = useMutation(
    trpc.recurringIssue.create.mutationOptions({
      meta: { errorToast: false }, // shown in the form
      onSuccess: async () => {
        // A due-today template spawns its first issue synchronously (see recurring-issues.ts),
        // so the issue list needs invalidating too, not just the recurring-templates list.
        await Promise.all([
          queryClient.invalidateQueries(trpc.recurringIssue.pathFilter()),
          queryClient.invalidateQueries(trpc.issue.pathFilter()),
        ]);
        onClose();
        toast.success('Recurring issue created');
      },
    }),
  );

  const canSubmit = !uploading && !!title.trim() && (!recurring || !!dueDate);

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (!canSubmit) return;
    if (recurring) {
      if (createRecurring.isPending) return;
      createRecurring.mutate({
        teamKey: team?.key ?? (teamKey || undefined),
        title,
        description: description || undefined,
        priority,
        assignee: assignee?.id,
        projectId: projectId || undefined,
        milestoneId: milestoneId || undefined,
        labels,
        firstDueDate: dueDate,
        intervalCount,
        intervalUnit,
      });
      return;
    }
    if (create.isPending) return;
    create.mutate({
      teamKey: team?.key ?? (teamKey || undefined),
      stateId: stateId || undefined,
      triage: inTriage || undefined,
      title,
      description: description || undefined,
      priority,
      assignee: assignee?.id,
      dueDate: dueDate || undefined,
      dueTime: (dueDate && dueTime) || undefined,
      targetDate: targetDate ?? undefined,
      projectId: projectId || undefined,
      milestoneId: milestoneId || undefined,
      labels,
    });
  };

  const error = create.error ?? createRecurring.error;
  const pending = create.isPending || createRecurring.isPending;

  const projectOptions = [
    { value: '', label: 'No project', icon: <Box size={14} /> },
    ...(projects ?? []).map((p) => ({ value: p.id, label: p.name, icon: <Box size={14} /> })),
  ];
  const milestoneOptions = [
    { value: '', label: 'No milestone', icon: <MilestoneIcon /> },
    ...(milestones ?? []).map((m) => ({
      value: m.id,
      label: m.name,
      icon: <MilestoneIcon progress={m.progress} />,
    })),
  ];
  const teamOptions: PickerOption<string>[] = [
    ...(intake
      ? [
          {
            value: UNROUTED,
            label: 'No team (triage)',
            keywords: ['unrouted', 'workspace', intake.key],
            icon: <Split size={14} />,
          },
        ]
      : []),
    ...(teams ?? []).map((t) => ({
      value: t.key,
      label: t.name,
      keywords: [t.key],
      indent: t.depth,
      icon: <TeamIcon icon={t.icon} teamKey={t.key} className="size-4 text-2xs" />,
    })),
  ];
  const statusOptions = (states ?? []).map((s) => ({
    value: s.id,
    label: s.name,
    icon: <StatusIcon type={s.type} />,
  }));
  const changeTeam = (key: string) => {
    setTeamKey(key);
    // Statuses are per team.
    setStateId('');
  };
  const changeProject = (id: string) => {
    setProjectId(id);
    // A milestone only exists within its project.
    setMilestoneId('');
  };

  if (phone) {
    return (
      <CreateIssueSheet
        fields={{
          title: { value: title, onChange: setTitle },
          description: {
            value: description,
            onChange: setDescription,
            onUploading: setUploading,
          },
          team: {
            value: teamValue,
            options: teamOptions,
            onChange: changeTeam,
          },
          status: {
            value: stateId || defaultState?.id || '',
            options: (states ?? []).map((s) => ({
              value: s.id,
              label: s.name,
              type: s.type,
              icon: <StatusIcon type={s.type} />,
            })),
            onChange: setStateId,
          },
          priority: {
            value: priority,
            options: PRIORITIES.map((p) => ({
              value: p.value,
              label: p.label,
              icon: <PriorityIcon priority={p.value} />,
            })),
            onChange: setPriority,
          },
          assignee: { value: assignee, onChange: setAssignee },
          dueDate: { value: dueDate, onChange: changeDueDate },
          dueTime: { value: dueTime, onChange: setDueTime },
          targetDate: { value: targetDate, onChange: setTargetDate },
          labels: { value: labels, onChange: setLabels, teamId: team?.id },
          project: { value: projectId, options: projectOptions, onChange: changeProject },
          milestone: { value: milestoneId, options: milestoneOptions, onChange: setMilestoneId },
          recurring: {
            enabled: recurring,
            onToggle: toggleRecurring,
            firstDueDate: { value: dueDate, onChange: changeDueDate },
            intervalCount: { value: intervalCount, onChange: setIntervalCount },
            intervalUnit: { value: intervalUnit, options: UNIT_OPTIONS, onChange: setIntervalUnit },
          },
        }}
        canSubmit={canSubmit}
        pending={pending}
        error={error?.message}
        onSubmit={submit}
        onClose={onClose}
      />
    );
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        className="top-[15vh] max-h-[80vh] translate-y-0 gap-0 overflow-y-auto sm:max-w-xl"
      >
        <DialogTitle className="sr-only">Create issue</DialogTitle>
        <form
          onSubmit={submit}
          onKeyDown={(e) => {
            // The pickers' popovers are portaled out of the form in the DOM but not in React, so
            // their key presses bubble here; only submit for keys pressed inside the form itself.
            if (!e.currentTarget.contains(e.target as Node)) return;
            if (isSubmitChord(e)) submit();
          }}
        >
          <InlineTitle
            autoFocus
            value={title}
            onChange={setTitle}
            placeholder="Issue title"
            className="text-base"
          />
          <InlineMarkdownEditor
            ref={descriptionRef}
            images
            onUploading={setUploading}
            value={description}
            onChange={setDescription}
            placeholder="Description"
            rows={4}
            className="mt-2 resize-none text-sm"
          />

          <div className="mt-3 grid grid-cols-2 gap-2">
            {/* Recurring templates have no status: each spawned issue starts in the default one. */}
            {!recurring && (
              <PickerField
                label="Status"
                value={stateId || defaultState?.id || ''}
                options={statusOptions}
                onChange={setStateId}
                placeholder="Change status…"
              />
            )}
            <PriorityPicker value={priority} onChange={setPriority} />
            <AssigneePicker assignee={assignee} onChange={(_id, picked) => setAssignee(picked)} />
            {recurring ? (
              <Button
                type="button"
                variant="secondary"
                onClick={() => setRecurring(false)}
                className="justify-start font-normal"
              >
                <Repeat size={14} /> Recurring
              </Button>
            ) : (
              <div className="flex flex-wrap gap-2">
                <Input
                  type="date"
                  autoComplete="off"
                  value={dueDate}
                  onChange={(e) => changeDueDate(e.target.value)}
                  className="min-w-36 flex-1"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={() => toggleRecurring(true)}
                  aria-label="Make recurring"
                  className="shrink-0"
                >
                  <Repeat />
                </Button>
                {dueDate && (
                  <TimeInput value={dueTime} onChange={setDueTime} className="min-w-32 flex-1" />
                )}
              </div>
            )}
            {!recurring && (
              <FuzzyDateField
                label="Target date"
                placeholder="Target date"
                resolutions={ISSUE_TARGET_RESOLUTIONS}
                value={targetDate}
                onChange={setTargetDate}
              />
            )}
            <LabelsField
              variant="field"
              scope={team ? { teamId: team.id } : undefined}
              labels={labels.map((name) => ({ name }))}
              onChange={setLabels}
            />
            <PickerField
              value={projectId}
              options={projectOptions}
              onChange={changeProject}
              placeholder="Set project…"
            />
            {projectId && (
              <PickerField
                value={milestoneId}
                options={milestoneOptions}
                // While the list loads, a preset milestone has no option to show yet.
                fallback={{ value: milestoneId, label: 'Milestone…', icon: <MilestoneIcon /> }}
                onChange={setMilestoneId}
                placeholder="Set milestone…"
              />
            )}
            {teams && (teams.length > 1 || intake) && (
              <PickerField
                value={teamValue}
                options={teamOptions}
                onChange={changeTeam}
                placeholder="Choose team…"
              />
            )}
          </div>

          {recurring && (
            <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md border border-border bg-panel px-3 py-2 text-sm">
              <span className="text-muted-foreground">First due</span>
              <Input
                type="date"
                autoComplete="off"
                value={dueDate}
                onChange={(e) => changeDueDate(e.target.value)}
                className="w-40"
              />
              <span className="text-muted-foreground">repeats every</span>
              <Input
                type="number"
                min={1}
                step={1}
                value={intervalCount}
                onChange={(e) =>
                  setIntervalCount(Math.max(1, Math.round(Number(e.target.value)) || 1))
                }
                className="w-16"
                aria-label="Interval"
              />
              <div className="w-28">
                <PickerField
                  value={intervalUnit}
                  options={UNIT_OPTIONS}
                  onChange={setIntervalUnit}
                  label="Interval unit"
                />
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Cancel recurring"
                onClick={() => setRecurring(false)}
                className="ml-auto"
              >
                <X />
              </Button>
            </div>
          )}

          {error && <p className="mt-3 text-sm text-destructive">{error.message}</p>}

          <div className="mt-4 flex items-center justify-between">
            <AddImageButton onClick={() => descriptionRef.current?.pickImages()} />
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={!canSubmit || pending}>
                {pending ? 'Creating…' : recurring ? 'Create recurring issue' : 'Create issue'}
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
