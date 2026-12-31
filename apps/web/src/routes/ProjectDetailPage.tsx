import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type Announcements,
  type UniqueIdentifier,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { cn } from 'cn';
import {
  CalendarDays,
  GripVertical,
  Link2,
  MoreHorizontal,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  Link,
  NavLink,
  Outlet,
  useLocation,
  useNavigate,
  useOutletContext,
  useParams,
} from 'react-router';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { FavoriteButton } from '../components/FavoriteButton';
import { IssueContextMenu } from '../components/IssueContextMenu';
import { MilestoneIcon, PriorityIcon, StatusIcon } from '../components/Icons';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { CreateIssueDialog } from '../components/CreateIssueDialog';
import { Field } from '../components/Field';
import { DateRangeChip, FuzzyDateField } from '../components/FuzzyDateFields';
import { InlineInput, InlineMarkdownEditor } from '../components/InlineField';
import { ProjectStatusPicker } from '../components/IssuePickers';
import { Loading } from '../components/Loading';
import { ProjectActivity } from '../components/ProjectActivity';
import { ProjectInitiatives, useShowsInitiatives } from '../components/ProjectInitiatives';
import { ProjectGoal } from '../components/ProjectGoal';
import { PhoneHeader, RoundButton } from '../components/PhoneHeader';
import { ProjectTrashedBanner, useRestoreProject } from '../components/ProjectTrash';
import { agentPanel } from '../lib/agentPanel';
import { useAgentOffered } from '../lib/sidebar';
import { useFavoriteToggle } from '../lib/favorites';
import { SHORTCUTS } from '../lib/shortcuts';
import { useTabTitle } from '../lib/tabs';
import { copyText } from '../lib/useIssueShortcuts';
import { useShortcut } from '../lib/useShortcut';
import { toast } from '../lib/toast';
import {
  useTRPC,
  useTRPCClient,
  type IssueListItem,
  type MilestoneListItem,
  type ProjectDetail,
} from '../lib/trpc';
import { formatMonthDay } from '../lib/dates';
import { useIsPhone } from '../lib/useViewport';
import { appUrl } from '../lib/workspace';

/** Where "New issue" was clicked: the page header, or a milestone's group (`''` = no milestone). */
type Creating = { milestoneId: string } | null;

type ProjectTab = 'overview' | 'activity' | 'issues';

/** The tab a path shows; a trailing slash (`/activity/`) is still that tab. */
function tabOf(pathname: string): ProjectTab {
  const last = pathname.replace(/\/+$/, '').split('/').pop();
  return last === 'activity' || last === 'issues' ? last : 'overview';
}

/** What the project page's layout hands its tabs through `<Outlet context>`. */
type ProjectTabContext = {
  project: ProjectDetail;
  phone: boolean;
  /** Milestones, issues and the project itself embed each other's names/status, so refresh all. */
  refresh: () => Promise<unknown>;
  patch: (p: Parameters<ReturnType<typeof useUpdateProject>['mutate']>[0]['patch']) => void;
};
const useProjectTab = () => useOutletContext<ProjectTabContext>();

function useUpdateProject(onSuccess: () => Promise<unknown>) {
  const trpc = useTRPC();
  return useMutation(trpc.project.update.mutationOptions({ onSuccess }));
}

/**
 * The project page's layout route: title, tab strip and properties. Its tabs are child routes —
 * Overview (`/project/:id`), Activity (`/activity`), Issues (`/issues`) — rendered by `<Outlet>`.
 */
export function ProjectDetailPage() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { id = '' } = useParams();
  const { pathname } = useLocation();
  const tab = tabOf(pathname);
  const { data: project, isPending, error } = useQuery(trpc.project.get.queryOptions({ id }));

  // The tabs are rendered only once the project has loaded, but the issues and milestones they
  // show need just the route's id: start them now, in parallel with project.get, not after it.
  useEffect(() => {
    if (!id || tab === 'activity') return;
    void queryClient.prefetchQuery(trpc.milestone.list.queryOptions({ projectId: id }));
    if (tab === 'issues') {
      void queryClient.prefetchQuery(trpc.issue.list.queryOptions({ projectId: id }));
    }
  }, [id, tab, queryClient, trpc]);

  if (isPending) return <Loading className="p-6" />;
  if (error) {
    return (
      <div className="p-6 text-sm">
        <p className="text-destructive">{error.message}</p>
        <Link to="/projects" className="text-primary hover:underline">
          Back to all projects
        </Link>
      </div>
    );
  }
  if (project.deletedAt) return <TrashedProjectView project={project} />;
  // Keyed by id so switching projects resets the uncontrolled title/description fields.
  return <ProjectView key={project.id} project={project} />;
}

/** A project in the trash: its name and Restore / Delete for good, nothing to edit. */
function TrashedProjectView({ project }: { project: ProjectDetail }) {
  const phone = useIsPhone();
  useTabTitle(project.name);
  return phone ? (
    <div className="pb-8">
      <PhoneHeader fallback="/trash" />
      <div className="px-4">
        <div className="mt-1 text-sm text-muted-foreground">Project</div>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">{project.name}</h1>
        <ProjectTrashedBanner project={project} className="mt-4" />
      </div>
    </div>
  ) : (
    <div className="mx-auto max-w-5xl px-6 py-5">
      <div className="mb-2 flex h-6 items-center gap-2 text-xs text-muted-foreground">
        <Link to="/trash" className="hover:text-foreground">
          Trash
        </Link>
        <span>/</span>
        <span className="truncate">{project.name}</span>
      </div>
      <h1 className="text-xl font-semibold tracking-tight">{project.name}</h1>
      <ProjectTrashedBanner project={project} className="mt-4" />
    </div>
  );
}

function ProjectView({ project }: { project: ProjectDetail }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const phone = useIsPhone();
  useTabTitle(project.name);

  // Issues and initiatives embed a denormalized `project` (name/status/...), so a rename, status
  // change, or delete here must also invalidate their cached queries or they'd show stale data.
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries(trpc.project.pathFilter()),
      queryClient.invalidateQueries(trpc.milestone.pathFilter()),
      queryClient.invalidateQueries(trpc.issue.pathFilter()),
      queryClient.invalidateQueries(trpc.initiative.pathFilter()),
    ]);
  const update = useUpdateProject(refresh);
  const [deleting, setDeleting] = useState(false);

  const patch: ProjectTabContext['patch'] = (p) => update.mutate({ id: project.id, patch: p });
  const context: ProjectTabContext = { project, phone, refresh, patch };

  // Linear's project shortcuts (desktop).
  const [picker, setPicker] = useState<'status' | 'start' | 'target' | 'initiatives'>();
  // P then N works with the field left out too: it shows for as long as its picker is open.
  const showInitiatives = useShowsInitiatives(project.id) || picker === 'initiatives';
  const pickerProps = (kind: NonNullable<typeof picker>) => ({
    open: picker === kind,
    onOpenChange: (open: boolean) => setPicker(open ? kind : undefined),
  });
  const favorite = useFavoriteToggle('project', project.id);
  const on = { enabled: !phone };
  const projectUrl = appUrl(`/project/${project.id}`);
  useShortcut(SHORTCUTS.projectStatus, () => setPicker('status'), on);
  useShortcut(SHORTCUTS.projectInitiatives, () => setPicker('initiatives'), on);
  useShortcut(SHORTCUTS.startDate, () => setPicker('start'), on);
  useShortcut(SHORTCUTS.targetDate, () => setPicker('target'), on);
  useShortcut(SHORTCUTS.projectFavorite, favorite.toggle, on);
  useShortcut(SHORTCUTS.projectActivity, () => navigate(`/project/${project.id}/activity`), on);
  useShortcut(
    SHORTCUTS.projectUpdate,
    () => navigate(`/project/${project.id}/activity`, { state: { compose: 'update' } }),
    on,
  );
  useShortcut(SHORTCUTS.copyProjectId, () => copyText(project.id, 'ID'), on);
  useShortcut(SHORTCUTS.copyProjectUrl, () => copyText(projectUrl, 'link'), on);
  useShortcut(SHORTCUTS.copyProjectTitle, () => copyText(project.name, 'title'), on);
  useShortcut(
    SHORTCUTS.back,
    () => ((window.history.state?.idx ?? 0) > 0 ? navigate(-1) : navigate('/projects')),
    on,
  );

  const title = (
    <InlineInput
      defaultValue={project.name}
      onBlur={(e) => {
        const name = e.target.value.trim();
        if (name && name !== project.name) patch({ name });
      }}
      enterKeyHint={phone ? 'done' : undefined}
      onKeyDown={phone ? (e) => e.key === 'Enter' && e.currentTarget.blur() : undefined}
      className={
        phone
          ? 'mt-1 text-2xl font-semibold tracking-tight desk:text-2xl'
          : 'text-xl font-semibold tracking-tight desk:text-xl'
      }
    />
  );

  const goal = (
    <ProjectGoal
      goal={project.goal}
      onSave={(goal) => patch({ goal })}
      placeholder="Add a goal: the outcome this project is for…"
      className={phone ? 'mt-1 text-base text-muted-foreground' : 'mt-1 text-muted-foreground'}
    />
  );

  const confirmDelete = () => setDeleting(true);
  const deleteDialog = (
    <DeleteProjectDialog
      project={project}
      open={deleting}
      onOpenChange={setDeleting}
      onDeleted={() => {
        // Drop this page's query rather than invalidate it: a refetch would 404 on the way out.
        navigate('/projects');
        queryClient.removeQueries(trpc.project.get.queryFilter({ id: project.id }));
        return refresh();
      }}
    />
  );

  // The phone layout follows the phone issue page (`IssuePhoneView`): round back / "…" buttons, a
  // big title, the properties as chips in one rounded panel, then the tabs.
  if (phone) {
    return (
      <div className="pb-8">
        <PhoneHeader fallback="/projects">
          <ProjectMenu onDelete={confirmDelete} />
        </PhoneHeader>
        {deleteDialog}

        <div className="px-4">
          <div className="mt-1 text-sm text-muted-foreground">Project</div>
          {title}
          {goal}
        </div>

        <div className="mx-2 mt-3 flex flex-wrap gap-2 rounded-3xl bg-panel p-2">
          <ProjectStatusPicker
            variant="chip"
            value={project.status}
            onChange={(status) => patch({ status })}
          />
          <DateRangeChip
            variant="secondary"
            start={project.startDate}
            target={project.targetDate}
            onStartChange={(startDate) => patch({ startDate })}
            onTargetChange={(targetDate) => patch({ targetDate })}
          />
        </div>

        {showInitiatives && (
          <div className="mt-3 px-4">
            <h2 className="text-sm text-muted-foreground">Initiatives</h2>
            <ProjectInitiatives projectId={project.id} phone />
          </div>
        )}

        <div className="mt-4 overflow-x-auto px-4">
          <ProjectTabs projectId={project.id} phone />
        </div>

        <Outlet context={context} />
      </div>
    );
  }

  return (
    <div className="mx-auto grid max-w-5xl grid-cols-[1fr_15rem] gap-8 px-6 py-5">
      <div className="min-w-0">
        <div className="mb-2 flex h-6 items-center gap-2 text-xs text-muted-foreground">
          <Link to="/projects" className="hover:text-foreground">
            Projects
          </Link>
          <span>/</span>
          <span className="truncate">{project.name}</span>
          <FavoriteButton kind="project" id={project.id} />
          <ProjectMenu compact onDelete={confirmDelete} />
        </div>

        {title}
        {goal}

        <div className="mt-3">
          <ProjectTabs projectId={project.id} />
        </div>

        <Outlet context={context} />
      </div>

      <aside data-properties className="flex flex-col gap-3 self-start text-sm">
        <Field label="Status">
          <ProjectStatusPicker
            value={project.status}
            onChange={(status) => patch({ status })}
            {...pickerProps('status')}
          />
        </Field>

        <Field label="Start date">
          <FuzzyDateField
            label="Start date"
            value={project.startDate}
            onChange={(startDate) => patch({ startDate })}
            {...pickerProps('start')}
          />
        </Field>
        <Field label="Target date">
          <FuzzyDateField
            label="Target date"
            target
            value={project.targetDate}
            onChange={(targetDate) => patch({ targetDate })}
            {...pickerProps('target')}
          />
        </Field>

        {showInitiatives && (
          <Field label="Initiatives">
            <ProjectInitiatives projectId={project.id} {...pickerProps('initiatives')} />
          </Field>
        )}

        {deleteDialog}
      </aside>
    </div>
  );
}

/**
 * Overview / Activity / Issues. Like `ViewSwitch`, the route is the source of truth: `value` comes
 * from the path and each trigger wraps a `NavLink`, so back/forward and open-in-new-tab work.
 */
function ProjectTabs({ projectId, phone }: { projectId: string; phone?: boolean }) {
  const { pathname } = useLocation();
  const base = `/project/${projectId}`;
  const value = tabOf(pathname);
  const triggerCls = phone ? 'h-8 px-3.5 text-base' : undefined;
  return (
    <Tabs value={value}>
      <TabsList className={phone ? 'h-9' : undefined}>
        <TabsTrigger value="overview" asChild className={triggerCls}>
          <NavLink to={base} end>
            Overview
          </NavLink>
        </TabsTrigger>
        <TabsTrigger value="activity" asChild className={triggerCls}>
          <NavLink to={`${base}/activity`} end>
            Activity
          </NavLink>
        </TabsTrigger>
        <TabsTrigger value="issues" asChild className={triggerCls}>
          <NavLink to={`${base}/issues`} end>
            Issues
          </NavLink>
        </TabsTrigger>
      </TabsList>
    </Tabs>
  );
}

/** Overview: the description and the milestones. */
export function ProjectOverviewTab() {
  const { project, phone, refresh, patch } = useProjectTab();
  const trpc = useTRPC();
  const { data: milestones } = useQuery(
    trpc.milestone.list.queryOptions({ projectId: project.id }),
  );

  // Read at blur time, not from the closure: a remount (the `key` below) flushes the old editor's
  // `onBlur` with the description it was created from, which would save the same text again.
  const saved = useRef(project.description ?? '');
  saved.current = project.description ?? '';

  const description = (
    <InlineMarkdownEditor
      // Keyed by value, so a save that lands after this tab mounted (or an edit from elsewhere)
      // resets the uncontrolled field instead of leaving stale text that a blur would save back.
      key={project.description ?? ''}
      defaultValue={project.description ?? ''}
      onBlur={(value) => value !== saved.current && patch({ description: value || null })}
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

  return (
    <>
      {phone ? <div className="px-4">{description}</div> : description}
      <Milestones projectId={project.id} milestones={milestones} onChange={refresh} phone={phone} />
    </>
  );
}

/** Activity: comments and updates. */
export function ProjectActivityTab() {
  const { project, phone } = useProjectTab();
  return <ProjectActivity project={project} phone={phone} />;
}

/** Issues: the project's issues, grouped by milestone. */
export function ProjectIssuesTab() {
  const { project, phone } = useProjectTab();
  const trpc = useTRPC();
  const [creatingIssue, setCreatingIssue] = useState<Creating>(null);
  const { data: issues } = useQuery(trpc.issue.list.queryOptions({ projectId: project.id }));
  const { data: milestones } = useQuery(
    trpc.milestone.list.queryOptions({ projectId: project.id }),
  );

  // Linear's project view: one group per milestone, in milestone order, then the rest. With no
  // milestones there is a single, headerless group. An issue whose milestone isn't in the list
  // (still loading, or created elsewhere since it was fetched) goes in the last group rather than
  // disappearing.
  const groups = useMemo(() => {
    const known = new Set(milestones?.map((m) => m.id));
    const byMilestone = new Map<string, IssueListItem[]>();
    for (const issue of issues ?? []) {
      const key = issue.milestoneId && known.has(issue.milestoneId) ? issue.milestoneId : '';
      byMilestone.set(key, [...(byMilestone.get(key) ?? []), issue]);
    }
    return [
      ...(milestones ?? []).map((m) => ({ milestone: m, items: byMilestone.get(m.id) ?? [] })),
      { milestone: null, items: byMilestone.get('') ?? [] },
    ];
  }, [issues, milestones]);
  const grouped = !!milestones?.length;

  const issueList = (
    <>
      {issues?.length === 0 && !grouped && (
        <p className={cn('text-muted-foreground', phone ? 'text-base' : 'text-sm')}>
          No issues in this project yet.
        </p>
      )}
      {issues &&
        groups.map(({ milestone, items }) =>
          // Empty milestones still get a header (and its "+"); an empty "No milestone" doesn't.
          !grouped || milestone || items.length ? (
            <section key={milestone?.id ?? ''} className={cn(phone && grouped && 'mb-3')}>
              {grouped && (
                <div
                  className={cn(
                    'flex items-center gap-2 bg-panel font-medium',
                    phone ? 'h-10 rounded-xl pr-1 pl-3 text-base' : 'h-8 rounded-md px-2 text-sm',
                  )}
                >
                  <MilestoneIcon progress={milestone?.progress} />
                  <span className="min-w-0 truncate">{milestone?.name ?? 'No milestone'}</span>
                  <span className="text-muted-foreground">{items.length}</span>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        size={phone ? 'icon' : 'icon-xs'}
                        variant="ghost"
                        className={cn('ml-auto', phone && 'size-8 rounded-full')}
                        aria-label={`New issue in ${milestone?.name ?? 'no milestone'}`}
                        onClick={() => setCreatingIssue({ milestoneId: milestone?.id ?? '' })}
                      >
                        <Plus />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>New issue</TooltipContent>
                  </Tooltip>
                </div>
              )}
              {items.map((issue) => (
                <IssueRow key={issue.id} issue={issue} phone={phone} />
              ))}
            </section>
          ) : null,
        )}
    </>
  );

  const createDialog = creatingIssue && (
    <CreateIssueDialog
      defaultProjectId={project.id}
      defaultMilestoneId={creatingIssue.milestoneId || undefined}
      onClose={() => setCreatingIssue(null)}
    />
  );

  if (phone) {
    return (
      <>
        <PhoneSection
          title="Issues"
          action={
            <RoundButton
              aria-label="New issue"
              onClick={() => setCreatingIssue({ milestoneId: '' })}
              className="size-9 [&_svg:not([class*='size-'])]:size-5"
            >
              <Plus />
            </RoundButton>
          }
        >
          {issueList}
        </PhoneSection>
        {createDialog}
      </>
    );
  }

  return (
    <div className="mt-4">
      <div className="mb-2 flex h-6 items-center justify-between">
        <h2 className="text-xs font-medium text-muted-foreground">Issues</h2>
        <Button size="xs" variant="outline" onClick={() => setCreatingIssue({ milestoneId: '' })}>
          New issue
        </Button>
      </div>
      {issueList}
      {createDialog}
    </div>
  );
}

/** A section of the phone project page: a divider, a big heading, and a round "+" beside it. */
function PhoneSection({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="mt-8 border-t border-border px-4 pt-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-lg font-medium">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/**
 * "Delete <name>?": moves the project to the trash (its issues leave it until it is restored),
 * then toasts with Undo and calls `onDeleted`.
 */
function DeleteProjectDialog({
  project,
  open,
  onOpenChange,
  onDeleted,
}: {
  project: ProjectDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted: () => unknown;
}) {
  const trpc = useTRPC();
  const restore = useRestoreProject();
  // Refetched on open, so the count is current (the page's copy may be minutes old).
  const { data: fresh } = useQuery({
    ...trpc.project.get.queryOptions({ id: project.id }),
    enabled: open,
    staleTime: 0,
  });
  const remove = useMutation(
    trpc.project.delete.mutationOptions({
      meta: { errorToast: "Couldn't delete the project" },
      onSuccess: () => {
        onOpenChange(false);
        toast.success(`Deleted ${project.name}`, {
          description: `You can restore it from the trash for ${TRASH_DAYS} days.`,
          action: { label: 'Undo', onClick: () => void restore(project) },
        });
        return onDeleted();
      },
    }),
  );
  const count = (fresh ?? project).issueCount;
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Delete "${project.name}"?`}
      description={
        <>
          Deleted projects stay in the trash for {TRASH_DAYS} days before they are deleted for good.{' '}
          {count
            ? `Its ${plural(count, 'issue')} ${count === 1 ? 'leaves' : 'leave'} the project, and ${count === 1 ? 'returns' : 'return'} if you restore it.`
            : null}
        </>
      }
      pending={remove.isPending}
      onConfirm={() => remove.mutate({ id: project.id })}
    />
  );
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
/** The server's `TRASH_RETENTION_DAYS`. */
const TRASH_DAYS = 30;

function ProjectMenu({ onDelete, compact }: { onDelete: () => void; compact?: boolean }) {
  const copyLink = () => navigator.clipboard?.writeText(window.location.href).catch(() => {});
  // The dialog opens once the menu has closed: its focus return would otherwise dismiss it.
  const deleting = useRef(false);
  const agentOffered = useAgentOffered();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {compact ? (
          <Button variant="ghost" size="icon-xs" aria-label="More actions">
            <MoreHorizontal />
          </Button>
        ) : (
          <RoundButton aria-label="More actions">
            <MoreHorizontal />
          </RoundButton>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align={compact ? 'start' : 'end'}
        className="min-w-48"
        onCloseAutoFocus={(e) => {
          if (!deleting.current) return;
          e.preventDefault();
          deleting.current = false;
          onDelete();
        }}
      >
        {agentOffered && (
          <DropdownMenuItem onSelect={agentPanel.open}>
            <Sparkles /> Ask agent
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={copyLink}>
          <Link2 /> Copy link
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={() => (deleting.current = true)}>
          <Trash2 /> Delete project
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function IssueRow({ issue, phone }: { issue: IssueListItem; phone?: boolean }) {
  return (
    <IssueContextMenu issue={issue}>
      <Link
        to={`/issue/${issue.identifier}`}
        className={cn(
          'flex items-center gap-2 border-b border-border/60',
          phone ? 'h-11 gap-2.5 text-base active:bg-accent' : 'h-9 hover:bg-accent',
        )}
      >
        {!phone && <PriorityIcon priority={issue.priority} />}
        <StatusIcon type={issue.state.type} />
        <span
          className={cn(
            'shrink-0 font-mono text-muted-foreground',
            phone ? 'text-sm' : 'w-14 text-xs',
          )}
        >
          {issue.identifier}
        </span>
        <span className="min-w-0 flex-1 truncate">{issue.title}</span>
        {issue.dueDate && (
          <span
            className={cn(
              'shrink-0 tabular-nums text-muted-foreground',
              phone ? 'text-sm' : 'text-xs',
            )}
            title={issue.dueDate}
          >
            {formatMonthDay(issue.dueDate)}
          </span>
        )}
      </Link>
    </IssueContextMenu>
  );
}

/** The project's milestones: add, rename, re-date, delete, with each one's progress. */
function Milestones({
  projectId,
  milestones,
  onChange,
  phone,
}: {
  projectId: string;
  milestones: MilestoneListItem[] | undefined;
  onChange: () => Promise<unknown>;
  /** The phone page's look: a big heading, taller rows, controls always visible. */
  phone?: boolean;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');

  const create = useMutation(
    trpc.milestone.create.mutationOptions({
      meta: { errorToast: false }, // shown under the field
      onSuccess: async () => {
        setName('');
        await onChange();
      },
    }),
  );
  const update = useMutation(trpc.milestone.update.mutationOptions({ onSuccess: onChange }));
  const remove = useMutation(trpc.milestone.delete.mutationOptions({ onSuccess: onChange }));

  // Drop = the new order right away (the issue groups read the same query, so they move too),
  // rolled back if the server refuses, e.g. because a milestone was added elsewhere meanwhile.
  // Quick successive drops are sent one after another (the `queue` chain), so the server applies
  // them in order, and only the last one to settle rolls back or refetches: an earlier one doing
  // it would show an intermediate order, or undo the later drop, while that drop is still queued.
  // Not TanStack's `scope`: a mutation it queues only resumes while the window has focus, so a
  // second drop followed by switching away would sit unsent.
  const trpcClient = useTRPCClient();
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  // The list as it was before the current burst of drops: what a failed burst rolls back to (a
  // later drop's own snapshot would be an earlier drop's order, which may have been refused too).
  const beforeBurst = useRef<MilestoneListItem[] | undefined>(undefined);
  const listKey = trpc.milestone.list.queryKey({ projectId });
  const reorderKey = trpc.milestone.reorder.mutationKey();
  const isLastReorder = () => queryClient.isMutating({ mutationKey: reorderKey }) <= 1;
  const reorderMutation = useMutation({
    ...trpc.milestone.reorder.mutationOptions({
      // The list has already been rolled back and refetched by then; the toast says why.
      meta: { errorToast: "Couldn't reorder milestones" },
      onMutate: async ({ ids }) => {
        await queryClient.cancelQueries({ queryKey: listKey });
        const previous = queryClient.getQueryData(listKey);
        if (isLastReorder()) beforeBurst.current = previous;
        const byId = new Map(previous?.map((m) => [m.id, m]));
        queryClient.setQueryData(
          listKey,
          ids.map((id) => byId.get(id)!),
        );
      },
      onError: () => {
        if (beforeBurst.current && isLastReorder()) {
          queryClient.setQueryData(listKey, beforeBurst.current);
        }
      },
      onSettled: () =>
        isLastReorder() ? queryClient.invalidateQueries({ queryKey: listKey }) : undefined,
    }),
    mutationFn: (input: { projectId: string; ids: string[] }) => {
      const request = queue.current
        .catch(() => {})
        .then(() => trpcClient.milestone.reorder.mutate(input));
      queue.current = request;
      return request;
    },
  });
  const reorder = (ids: string[]) => reorderMutation.mutate({ projectId, ids });

  // A grip handle, not the whole row, starts a drag, so the name and date fields stay usable.
  // Mouse needs a few pixels of movement (a click on the handle is not a drag); keyboard: Space
  // lifts, arrows move, Space drops, Esc cancels.
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  // dnd-kit's default announcements read out ids; use names.
  const nameOf = (id: UniqueIdentifier) => milestones?.find((m) => m.id === id)?.name ?? '';
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up milestone ${nameOf(active.id)}.`,
    onDragOver: ({ active, over }) =>
      over ? `Milestone ${nameOf(active.id)} is over ${nameOf(over.id)}.` : undefined,
    onDragEnd: ({ active, over }) =>
      over
        ? `Milestone ${nameOf(active.id)} was dropped at ${nameOf(over.id)}'s position.`
        : `Milestone ${nameOf(active.id)} was dropped.`,
    onDragCancel: ({ active }) => `Moving milestone ${nameOf(active.id)} was canceled.`,
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim() && !create.isPending) create.mutate({ projectId, name });
  };

  const stopAdding = () => {
    setAdding(false);
    setName('');
  };

  const body = (
    <>
      {phone && milestones?.length === 0 && !adding && (
        <p className="text-base text-muted-foreground">
          Break the project into milestones to track its phases.
        </p>
      )}

      {milestones && milestones.length > 0 && (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          accessibility={{ announcements }}
          // A new attempt clears the previous failure's message.
          onDragStart={() => reorderMutation.reset()}
          onDragEnd={({ active, over }) => {
            if (!over || active.id === over.id) return;
            const ids = milestones.map((m) => m.id);
            reorder(arrayMove(ids, ids.indexOf(String(active.id)), ids.indexOf(String(over.id))));
          }}
        >
          <SortableContext items={milestones} strategy={verticalListSortingStrategy}>
            {milestones.map((m) => (
              <MilestoneRow
                key={m.id}
                milestone={m}
                phone={phone}
                onRename={(name) => update.mutate({ id: m.id, patch: { name } })}
                onTargetDate={(targetDate) => update.mutate({ id: m.id, patch: { targetDate } })}
                onDelete={() => remove.mutate({ id: m.id })}
              />
            ))}
          </SortableContext>
        </DndContext>
      )}

      {adding && (
        <form onSubmit={submit} className="mt-2 flex items-center gap-2">
          <MilestoneIcon />
          <Input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && stopAdding()}
            placeholder="Milestone name"
            enterKeyHint={phone ? 'done' : undefined}
            className={cn('flex-1', phone && 'h-10')}
          />
          <Button
            type="submit"
            size="sm"
            disabled={!name.trim() || create.isPending}
            className={cn(phone && 'h-10 px-4 text-base')}
          >
            Add
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={stopAdding}
            className={cn(phone && 'h-10 px-3 text-base')}
          >
            Done
          </Button>
        </form>
      )}
      {create.error && <p className="mt-2 text-sm text-destructive">{create.error.message}</p>}
    </>
  );

  if (phone) {
    return (
      <PhoneSection
        title="Milestones"
        action={
          !adding && (
            <RoundButton
              aria-label="Add milestone"
              onClick={() => setAdding(true)}
              className="size-9 [&_svg:not([class*='size-'])]:size-5"
            >
              <Plus />
            </RoundButton>
          )
        }
      >
        {body}
      </PhoneSection>
    );
  }

  return (
    // Linear's: no heading or hint until there is a milestone, just a quiet "+ Milestone".
    <div className="mt-6">
      {(adding || !!milestones?.length) && (
        <h2 className="mb-2 flex h-6 items-center text-xs font-medium text-muted-foreground">
          Milestones
        </h2>
      )}
      {body}
      {!adding && (
        <Button
          size="sm"
          variant="ghost"
          onClick={() => setAdding(true)}
          className="mt-2 -ml-2 text-muted-foreground"
        >
          <Plus />
          Milestone
        </Button>
      )}
    </div>
  );
}

function MilestoneRow({
  milestone: m,
  phone,
  onRename,
  onTargetDate,
  onDelete,
}: {
  milestone: MilestoneListItem;
  phone?: boolean;
  onRename: (name: string) => void;
  onTargetDate: (targetDate: string | null) => void;
  onDelete: () => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: m.id });
  const { total, completed } = m.progress;
  const percent = total ? Math.round((completed / total) * 100) : 0;

  return (
    <div
      ref={setNodeRef}
      // Vertical only: a list has nowhere to go sideways.
      style={{ transform: CSS.Translate.toString(transform && { ...transform, x: 0 }), transition }}
      className={cn(
        'group relative flex items-center gap-2 border-b border-border/60 bg-background',
        phone ? 'h-11' : 'h-9',
        isDragging && 'z-10 shadow-sm',
      )}
    >
      <Button
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        type="button"
        size="icon-xs"
        variant="ghost"
        aria-label={`Reorder ${m.name}`}
        className={cn(
          'cursor-grab touch-none text-muted-foreground active:cursor-grabbing',
          // Desktop: in the page gutter (24px), left of the row, so the row's own layout is
          // unchanged. Phone: the gutter is too narrow, so it leads the row, always shown.
          phone
            ? '-ml-1 size-7 shrink-0'
            : 'absolute top-1/2 -left-6 -translate-y-1/2 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100',
        )}
      >
        <GripVertical />
      </Button>
      <MilestoneIcon progress={m.progress} />
      <InlineInput
        // Keyed by name, so a rename from elsewhere resets the uncontrolled field.
        key={m.name}
        defaultValue={m.name}
        aria-label="Milestone name"
        onBlur={(e) => {
          const next = e.target.value.trim();
          if (next && next !== m.name) onRename(next);
          else e.target.value = m.name;
        }}
        enterKeyHint={phone ? 'done' : undefined}
        onKeyDown={phone ? (e) => e.key === 'Enter' && e.currentTarget.blur() : undefined}
        className={cn('min-w-0 flex-1', phone ? 'h-9 text-base desk:text-base' : 'h-7 text-sm')}
      />
      <span
        className={cn('shrink-0 tabular-nums text-muted-foreground', phone ? 'text-sm' : 'text-xs')}
        title={`${completed} of ${total} issues completed`}
      >
        {phone ? `${completed}/${total}` : `${percent}% · ${completed}/${total}`}
      </span>
      {phone ? (
        <MilestoneDate value={m.targetDate ?? ''} onChange={onTargetDate} />
      ) : (
        <Input
          type="date"
          aria-label="Target date"
          value={m.targetDate ?? ''}
          onChange={(e) => onTargetDate(e.target.value || null)}
          className="h-6 w-32 shrink-0 px-1.5 text-xs"
        />
      )}
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={`Delete ${m.name}`}
            // Always shown on phones: there is no hover to reveal it.
            className={cn(
              phone
                ? 'size-8 shrink-0 text-muted-foreground'
                : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100',
            )}
            onClick={() =>
              confirm(`Delete milestone ${m.name}? Its issues stay in the project.`) && onDelete()
            }
          >
            <Trash2 />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Delete milestone</TooltipContent>
      </Tooltip>
    </div>
  );
}

/**
 * A milestone's target date on a phone: the short date (or a calendar icon when unset), covered by
 * a transparent native date input that takes the tap, like `DateChip`.
 */
function MilestoneDate({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string | null) => void;
}) {
  return (
    <div className="relative flex h-8 shrink-0 items-center rounded-full bg-secondary px-2.5 text-sm text-muted-foreground">
      {value ? formatMonthDay(value) : <CalendarDays className="size-4" />}
      <input
        type="date"
        aria-label="Target date"
        value={value}
        onChange={(e) => onChange(e.target.value || null)}
        className="absolute inset-0 size-full cursor-pointer opacity-0"
      />
    </div>
  );
}
