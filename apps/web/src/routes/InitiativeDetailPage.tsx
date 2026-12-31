import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatFuzzy } from '@task-app/shared/fuzzy-date';
import { cn } from 'cn';
import { Link2, MoreHorizontal, Plus, Trash2, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { FavoriteButton } from '../components/FavoriteButton';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Field } from '../components/Field';
import { DateRangeChip, FuzzyDateField } from '../components/FuzzyDateFields';
import { MilestoneIcon, ProjectStatusIcon } from '../components/Icons';
import { InlineMarkdownEditor, SavedInput } from '../components/InlineField';
import {
  AddProjectPicker,
  InitiativeStatusPicker,
  PriorityPicker,
  TeamPicker,
} from '../components/IssuePickers';
import { LabelsChip, LabelsField } from '../components/Labels';
import { Loading } from '../components/Loading';
import { PhoneHeader, RoundButton } from '../components/PhoneHeader';
import { useRole } from '../lib/auth';
import { todayISO } from '../lib/dates';
import { useFavoriteToggle } from '../lib/favorites';
import { isGone } from '../lib/liveQueries';
import { SHORTCUTS } from '../lib/shortcuts';
import { useTabTitle } from '../lib/tabs';
import { copyText } from '../lib/useIssueShortcuts';
import { useShortcut } from '../lib/useShortcut';
import { toast } from '../lib/toast';
import { useTRPC, type RouterInputs, type RouterOutputs } from '../lib/trpc';
import { useIsPhone } from '../lib/useViewport';
import { appUrl } from '../lib/workspace';

type InitiativeDetail = RouterOutputs['initiative']['get'];
type InitiativePatch = RouterInputs['initiative']['update']['patch'];
type Progress = InitiativeDetail['progress'];

export function InitiativeDetailPage() {
  const trpc = useTRPC();
  const { id = '' } = useParams();
  const { data: initiative, isPending, error } = useQuery(trpc.initiative.get.queryOptions({ id }));

  if (isPending) return <Loading className="p-6" />;
  if (!initiative || isGone(error)) {
    return (
      <div className="p-6 text-sm">
        <p className="text-destructive">{error?.message}</p>
        <Link to="/initiatives" className="text-primary hover:underline">
          Back to all initiatives
        </Link>
      </div>
    );
  }
  // Keyed by id so switching initiatives resets the uncontrolled title/description fields.
  return <InitiativeView key={initiative.id} initiative={initiative} />;
}

/** "50% · 2 of 4 issues", or "No issues yet". */
const progressText = ({ percent, completed, total }: Progress) =>
  total ? `${percent}% · ${completed} of ${total} issues` : 'No issues yet';

function InitiativeView({ initiative }: { initiative: InitiativeDetail }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const phone = useIsPhone();
  useTabTitle(initiative.name);

  // Linear's initiative shortcuts (desktop).
  const [datePicker, setDatePicker] = useState<'start' | 'target'>();
  const dateProps = (kind: 'start' | 'target') => ({
    open: datePicker === kind,
    onOpenChange: (open: boolean) => setDatePicker(open ? kind : undefined),
  });
  const favorite = useFavoriteToggle('initiative', initiative.id);
  const on = { enabled: !phone };
  const initiativeUrl = appUrl(`/initiative/${initiative.id}`);
  useShortcut(SHORTCUTS.initiativeStart, () => setDatePicker('start'), on);
  useShortcut(SHORTCUTS.initiativeTarget, () => setDatePicker('target'), on);
  useShortcut(SHORTCUTS.initiativeFavorite, favorite.toggle, on);
  useShortcut(SHORTCUTS.copyInitiativeId, () => copyText(initiative.id, 'ID'), on);
  useShortcut(SHORTCUTS.copyInitiativeUrl, () => copyText(initiativeUrl, 'link'), on);
  useShortcut(SHORTCUTS.copyInitiativeTitle, () => copyText(initiative.name, 'title'), on);
  useShortcut(
    SHORTCUTS.back,
    () => ((window.history.state?.idx ?? 0) > 0 ? navigate(-1) : navigate('/initiatives')),
    on,
  );

  // Project pages list their initiatives, so a change here refreshes every initiative query.
  const refresh = () => queryClient.invalidateQueries(trpc.initiative.pathFilter());
  const update = useMutation(trpc.initiative.update.mutationOptions({ onSuccess: refresh }));
  const addProject = useMutation(
    trpc.initiative.addProject.mutationOptions({ onSuccess: refresh }),
  );
  const removeProject = useMutation(
    trpc.initiative.removeProject.mutationOptions({ onSuccess: refresh }),
  );
  const [deleting, setDeleting] = useState(false);
  const remove = useMutation(
    trpc.initiative.delete.mutationOptions({
      meta: { errorToast: "Couldn't delete the initiative" },
      onSuccess: () => {
        setDeleting(false);
        toast.success(`Deleted ${initiative.name}`);
        // Drop this page's query rather than invalidate it: a refetch would 404 on the way out.
        navigate('/initiatives');
        queryClient.removeQueries(trpc.initiative.get.queryFilter({ id: initiative.id }));
        return queryClient.invalidateQueries(trpc.initiative.list.pathFilter());
      },
    }),
  );

  const patch = (p: InitiativePatch) => update.mutate({ id: initiative.id, patch: p });
  const saveDescription = (value: string, descriptionBase?: string) =>
    update.mutateAsync({
      id: initiative.id,
      patch: { description: value || null, descriptionBase },
    });
  const { isAdmin } = useRole();
  const confirmDelete = () => setDeleting(true);
  const projectCount = initiative.projects.length;
  // Permanent, unlike a project's delete: initiatives have no trash.
  const deleteDialog = (
    <ConfirmDialog
      open={deleting}
      onOpenChange={setDeleting}
      title={`Delete "${initiative.name}"?`}
      description={
        <>
          {projectCount === 1 && 'Its project is kept, no longer part of it. '}
          {projectCount > 1 && `Its ${projectCount} projects are kept, no longer part of it. `}
          This can't be undone.
        </>
      }
      pending={remove.isPending}
      onConfirm={() => remove.mutate({ id: initiative.id })}
    />
  );
  const linked = initiative.projects.map((p) => p.id);
  const add = (projectId: string) => addProject.mutate({ initiativeId: initiative.id, projectId });
  const unlink = (projectId: string) =>
    removeProject.mutate({ initiativeId: initiative.id, projectId });

  const title = (
    <SavedInput
      value={initiative.name}
      onSave={(name) => patch({ name })}
      enterKeyHint={phone ? 'done' : undefined}
      onKeyDown={phone ? (e) => e.key === 'Enter' && e.currentTarget.blur() : undefined}
      className={
        phone
          ? 'mt-1 text-2xl font-semibold tracking-tight desk:text-2xl'
          : 'text-xl font-semibold tracking-tight desk:text-xl'
      }
    />
  );

  const description = (
    <InlineMarkdownEditor
      defaultValue={initiative.description ?? ''}
      onSave={saveDescription}
      placeholder="Add a description…"
      rows={phone ? undefined : 6}
      toolbar={phone ? 'floating' : undefined}
      className={
        phone
          ? 'mt-4 resize-none text-base leading-relaxed desk:text-base'
          : 'mt-3 rounded-md text-sm leading-relaxed focus-within:bg-panel'
      }
    />
  );

  const projects = (
    <div className="flex flex-col">
      {initiative.projects.length === 0 && (
        <p className={cn('text-muted-foreground', phone ? 'py-2 text-base' : 'py-1 text-sm')}>
          No projects yet. Add the projects that work toward this goal.
        </p>
      )}
      {initiative.projects.map((project) => (
        <div
          key={project.id}
          className={cn(
            'flex items-center gap-2 border-b border-border/60',
            phone ? 'h-11 text-base' : 'h-9',
          )}
        >
          <Link
            to={`/project/${project.id}`}
            className={cn(
              'flex h-full min-w-0 flex-1 items-center gap-2.5',
              phone ? 'active:bg-accent' : 'rounded-md px-1 hover:bg-accent',
            )}
          >
            <ProjectStatusIcon status={project.status} />
            <span className="min-w-0 flex-1 truncate">{project.name}</span>
            <MilestoneIcon progress={project.progress} />
            <span className="w-9 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
              {project.progress.percent}%
            </span>
            {project.targetDate && !phone && (
              <span
                className="w-16 shrink-0 text-right text-xs text-muted-foreground tabular-nums"
                title={project.targetDate}
              >
                {formatFuzzy(project.targetDate, todayISO())}
              </span>
            )}
          </Link>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size={phone ? 'icon' : 'icon-xs'}
                onClick={() => unlink(project.id)}
                disabled={removeProject.isPending}
                aria-label={`Remove ${project.name} from this initiative`}
                className="shrink-0 text-muted-foreground"
              >
                <X />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Remove from initiative</TooltipContent>
          </Tooltip>
        </div>
      ))}
    </div>
  );

  if (phone) {
    return (
      <div className="pb-8">
        <PhoneHeader fallback="/initiatives">
          <InitiativeMenu onDelete={confirmDelete} />
        </PhoneHeader>
        {deleteDialog}

        <div className="px-4">
          <div className="mt-1 text-sm text-muted-foreground">Initiative</div>
          {title}
        </div>

        <div className="mx-2 mt-3 flex flex-wrap gap-2 rounded-3xl bg-panel p-2">
          <InitiativeStatusPicker
            variant="chip"
            value={initiative.status}
            onChange={(status) => patch({ status })}
          />
          <PriorityPicker
            variant="chip"
            value={initiative.priority}
            onChange={(priority) => patch({ priority })}
          />
          <DateRangeChip
            variant="secondary"
            start={initiative.startDate}
            target={initiative.targetDate}
            onStartChange={(startDate) => patch({ startDate })}
            onTargetChange={(targetDate) => patch({ targetDate })}
          />
          <TeamPicker
            variant="chip"
            teamId={initiative.teamId ?? ''}
            team={initiative.team}
            onChange={(teamId) => patch({ teamId: teamId || null })}
          />
          <LabelsChip
            scope="initiative"
            labels={initiative.labels}
            onChange={(labels) => patch({ labels })}
          />
        </div>

        <div className="px-4">
          <p className="mt-3 text-sm text-muted-foreground">
            Progress: {progressText(initiative.progress)}
          </p>
          {description}
        </div>

        <section className="mt-8 border-t border-border px-4 pt-5">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-lg font-medium">Projects</h2>
            <AddProjectPicker exclude={linked} onPick={add}>
              <RoundButton aria-label="Add project">
                <Plus />
              </RoundButton>
            </AddProjectPicker>
          </div>
          {projects}
        </section>
      </div>
    );
  }

  return (
    <div className="mx-auto grid max-w-5xl grid-cols-[1fr_15rem] gap-8 px-6 py-5">
      <div className="min-w-0">
        <div className="mb-2 flex h-6 items-center gap-2 text-xs text-muted-foreground">
          <Link to="/initiatives" className="hover:text-foreground">
            Initiatives
          </Link>
          <span>/</span>
          <span className="truncate">{initiative.name}</span>
          <FavoriteButton kind="initiative" id={initiative.id} />
        </div>
        {title}
        {description}

        <section className="mt-6 border-t border-border pt-3">
          <div className="mb-1 flex h-7 items-center justify-between">
            <h2 className="text-xs font-medium text-muted-foreground">
              Projects{' '}
              <span className="tabular-nums">
                {initiative.projects.length > 0 && initiative.projects.length}
              </span>
            </h2>
            <AddProjectPicker exclude={linked} onPick={add}>
              <Button variant="ghost" size="xs" className="text-muted-foreground">
                <Plus /> Add project
              </Button>
            </AddProjectPicker>
          </div>
          {projects}
        </section>
      </div>

      <aside data-properties className="flex flex-col gap-3 self-start text-sm">
        <Field label="Status">
          <InitiativeStatusPicker
            value={initiative.status}
            onChange={(status) => patch({ status })}
          />
        </Field>
        <Field label="Priority">
          <PriorityPicker
            value={initiative.priority}
            onChange={(priority) => patch({ priority })}
          />
        </Field>
        <Field label="Start date">
          <FuzzyDateField
            label="Start date"
            value={initiative.startDate}
            onChange={(startDate) => patch({ startDate })}
            {...dateProps('start')}
          />
        </Field>
        <Field label="Target date">
          <FuzzyDateField
            label="Target date"
            target
            value={initiative.targetDate}
            onChange={(targetDate) => patch({ targetDate })}
            {...dateProps('target')}
          />
        </Field>
        <Field label="Team">
          <TeamPicker
            teamId={initiative.teamId ?? ''}
            team={initiative.team}
            onChange={(teamId) => patch({ teamId: teamId || null })}
          />
        </Field>
        <Field label="Labels">
          <LabelsField
            scope="initiative"
            labels={initiative.labels}
            onChange={(labels) => patch({ labels })}
          />
        </Field>
        <Field label="Progress">
          <div className="flex items-center gap-2 text-sm">
            <MilestoneIcon progress={initiative.progress} />
            {progressText(initiative.progress)}
          </div>
        </Field>

        {isAdmin && (
          <Button variant="destructive" onClick={confirmDelete} className="mt-4">
            <Trash2 /> Delete initiative
          </Button>
        )}
        {deleteDialog}
      </aside>
    </div>
  );
}

function InitiativeMenu({ onDelete }: { onDelete: () => void }) {
  const { isAdmin } = useRole();
  const copyLink = () => navigator.clipboard?.writeText(window.location.href).catch(() => {});
  // The dialog opens once the menu has closed: its focus return would otherwise dismiss it.
  const deleting = useRef(false);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <RoundButton aria-label="More actions">
          <MoreHorizontal />
        </RoundButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="min-w-48"
        onCloseAutoFocus={(e) => {
          if (!deleting.current) return;
          e.preventDefault();
          deleting.current = false;
          onDelete();
        }}
      >
        <DropdownMenuItem onSelect={copyLink}>
          <Link2 /> Copy link
        </DropdownMenuItem>
        {isAdmin && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => (deleting.current = true)}>
              <Trash2 /> Delete initiative
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
