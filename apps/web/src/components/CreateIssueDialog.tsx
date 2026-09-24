import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Box, Sparkles } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { PRIORITIES } from '../lib/meta';
import { useTRPC } from '../lib/trpc';
import { useIsPhone } from '../lib/useViewport';
import { CreateIssueSheet } from './CreateIssueSheet';
import { MilestoneIcon, PriorityIcon, StatusIcon } from './Icons';
import { InlineInput, InlineTextarea } from './InlineField';
import { PriorityPicker } from './IssuePickers';
import { PickerField } from './Picker';
import { TeamIcon } from './TeamIcon';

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
  const [teamKey, setTeamKey] = useState(defaultTeamKey ?? '');
  // '' = the server's default status for the team (its first "unstarted" one).
  const [stateId, setStateId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState(0);
  const [dueDate, setDueDate] = useState(defaultDueDate ?? '');
  const [dueTime, setDueTime] = useState('');
  const [projectId, setProjectId] = useState(defaultProjectId ?? '');
  const [milestoneId, setMilestoneId] = useState(defaultMilestoneId ?? '');
  const [labels, setLabels] = useState('');
  const { data: milestones } = useQuery(
    trpc.milestone.list.queryOptions({ projectId }, { enabled: !!projectId }),
  );

  // No explicit choice means the server's default: the first team.
  const team = teams?.find((t) => t.key === teamKey) ?? teams?.[0];
  // Only the phone sheet has a status chip.
  const { data: states } = useQuery(
    trpc.state.list.queryOptions(
      { teamId: team?.id ?? '' },
      { enabled: phone && !!team, staleTime: 60_000 },
    ),
  );
  const defaultState = states?.find((s) => s.type === 'unstarted') ?? states?.[0];

  // A time only means something alongside a date.
  const changeDueDate = (value: string) => {
    setDueDate(value);
    if (!value) setDueTime('');
  };

  const create = useMutation(
    trpc.issue.create.mutationOptions({
      onSuccess: async () => {
        await Promise.all([
          queryClient.invalidateQueries(trpc.issue.pathFilter()),
          queryClient.invalidateQueries(trpc.milestone.pathFilter()),
        ]);
        onClose();
      },
    }),
  );

  // Local LLM: turns "call the dentist friday, urgent" into structured fields.
  const fill = useMutation(
    trpc.ai.parseQuickAdd.mutationOptions({
      onSuccess: (r) => {
        setTitle(r.title);
        setDescription(r.description ?? '');
        setPriority(r.priority);
        changeDueDate(r.dueDate ?? '');
        setDueTime(r.dueTime ?? '');
        setLabels(r.labels.join(', '));
      },
    }),
  );

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (!title.trim() || create.isPending) return;
    create.mutate({
      teamKey: teamKey || undefined,
      stateId: stateId || undefined,
      title,
      description: description || undefined,
      priority,
      dueDate: dueDate || undefined,
      dueTime: (dueDate && dueTime) || undefined,
      projectId: projectId || undefined,
      milestoneId: milestoneId || undefined,
      labels: labels
        .split(',')
        .map((l) => l.trim())
        .filter(Boolean),
    });
  };

  const error = create.error ?? fill.error;
  const fillWithAI = () => title.trim() && fill.mutate({ text: title });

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
  const teamOptions = (teams ?? []).map((t) => ({
    value: t.key,
    label: t.name,
    keywords: [t.key],
    icon: <TeamIcon icon={t.icon} teamKey={t.key} className="size-3.5 text-[9px]" />,
  }));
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
          description: { value: description, onChange: setDescription },
          team: {
            value: team?.key ?? '',
            options: teamOptions,
            onChange: (key) => {
              setTeamKey(key);
              // Statuses are per team.
              setStateId('');
            },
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
          dueDate: { value: dueDate, onChange: changeDueDate },
          dueTime: { value: dueTime, onChange: setDueTime },
          labels: { value: labels, onChange: setLabels },
          project: { value: projectId, options: projectOptions, onChange: changeProject },
          milestone: { value: milestoneId, options: milestoneOptions, onChange: setMilestoneId },
        }}
        canSubmit={!!title.trim()}
        pending={create.isPending}
        error={error?.message}
        onSubmit={submit}
        onFill={fillWithAI}
        filling={fill.isPending}
        onClose={onClose}
      />
    );
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        className="top-[15vh] translate-y-0 gap-0 sm:max-w-xl"
      >
        <DialogTitle className="sr-only">Create issue</DialogTitle>
        <form
          onSubmit={submit}
          onKeyDown={(e) => {
            // The pickers' popovers are portaled out of the form in the DOM but not in React, so
            // their key presses bubble here; only submit for keys pressed inside the form itself.
            if (!e.currentTarget.contains(e.target as Node)) return;
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') submit();
          }}
        >
          <InlineInput
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Issue title — or describe it loosely and click ✨"
            className="text-base"
          />
          <InlineTextarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Description (Markdown)"
            rows={4}
            className="mt-2 resize-none text-sm"
          />

          <div className="mt-3 grid grid-cols-2 gap-2">
            <PriorityPicker value={priority} onChange={setPriority} />
            <div className="flex gap-2">
              <Input
                type="date"
                value={dueDate}
                onChange={(e) => changeDueDate(e.target.value)}
                className="min-w-0 flex-1"
              />
              {dueDate && (
                <Input
                  type="time"
                  value={dueTime}
                  onChange={(e) => setDueTime(e.target.value)}
                  className="w-28 shrink-0"
                  aria-label="Due time"
                />
              )}
            </div>
            <Input
              value={labels}
              onChange={(e) => setLabels(e.target.value)}
              placeholder="Labels, comma separated"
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
            {teams && teams.length > 1 && (
              <PickerField
                value={team!.key}
                options={teamOptions}
                onChange={setTeamKey}
                placeholder="Choose team…"
              />
            )}
          </div>

          {error && <p className="mt-3 text-sm text-destructive">{error.message}</p>}

          <div className="mt-4 flex items-center justify-between">
            <Button
              type="button"
              variant="outline"
              onClick={fillWithAI}
              disabled={!title.trim() || fill.isPending}
              title="Fill the fields from your text using the local LLM"
            >
              <Sparkles /> {fill.isPending ? 'Thinking…' : 'Fill with AI'}
            </Button>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={!title.trim() || create.isPending}>
                {create.isPending ? 'Creating…' : 'Create issue'}
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
