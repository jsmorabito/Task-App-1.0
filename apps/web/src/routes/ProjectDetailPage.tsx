import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { MilestoneIcon, PriorityIcon, StatusIcon } from '../components/Icons';
import { CreateIssueDialog } from '../components/CreateIssueDialog';
import { Field } from '../components/Field';
import { InlineInput, InlineTextarea } from '../components/InlineField';
import { ProjectStatusPicker } from '../components/IssuePickers';
import { useTabTitle } from '../lib/tabs';
import {
  useTRPC,
  type IssueListItem,
  type MilestoneListItem,
  type ProjectDetail,
} from '../lib/trpc';
import { formatMonthDay } from '../lib/dates';

export function ProjectDetailPage() {
  const trpc = useTRPC();
  const { id = '' } = useParams();
  const { data: project, isPending, error } = useQuery(trpc.project.get.queryOptions({ id }));
  // Fired in parallel with project.get, not gated behind it — these only need the route's id,
  // which is already known, so nesting them inside ProjectView would waterfall the round trips.
  const { data: issues } = useQuery(
    trpc.issue.list.queryOptions({ projectId: id }, { enabled: !!id }),
  );
  const { data: milestones } = useQuery(
    trpc.milestone.list.queryOptions({ projectId: id }, { enabled: !!id }),
  );

  if (isPending) return <p className="p-6 text-sm text-muted-foreground">Loading…</p>;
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
  // Keyed by id so switching projects resets the uncontrolled title/description fields.
  return <ProjectView key={project.id} project={project} issues={issues} milestones={milestones} />;
}

/** Where "New issue" was clicked: the page header, or a milestone's group (`''` = no milestone). */
type Creating = { milestoneId: string } | null;

function ProjectView({
  project,
  issues,
  milestones,
}: {
  project: ProjectDetail;
  issues: IssueListItem[] | undefined;
  milestones: MilestoneListItem[] | undefined;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [creatingIssue, setCreatingIssue] = useState<Creating>(null);
  useTabTitle(project.name);

  // Issues embed a denormalized `project` and `milestone` (name/status/...), so a rename, status
  // change, or delete here must also invalidate cached issue queries or they'd show stale data.
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries(trpc.project.pathFilter()),
      queryClient.invalidateQueries(trpc.milestone.pathFilter()),
      queryClient.invalidateQueries(trpc.issue.pathFilter()),
    ]);
  const update = useMutation(trpc.project.update.mutationOptions({ onSuccess: refresh }));
  const remove = useMutation(
    trpc.project.delete.mutationOptions({
      onSuccess: async () => {
        await refresh();
        navigate('/projects');
      },
    }),
  );

  const patch = (p: Parameters<typeof update.mutate>[0]['patch']) =>
    update.mutate({ id: project.id, patch: p });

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

  return (
    <div className="mx-auto grid max-w-5xl grid-cols-[1fr_15rem] gap-8 px-6 py-5">
      <div className="min-w-0">
        <div className="mb-2 flex h-6 items-center gap-2 text-xs text-muted-foreground">
          <Link to="/projects" className="hover:text-foreground">
            Projects
          </Link>
        </div>

        <InlineInput
          defaultValue={project.name}
          onBlur={(e) => {
            const name = e.target.value.trim();
            if (name && name !== project.name) patch({ name });
          }}
          className="text-xl font-semibold tracking-tight"
        />

        <InlineTextarea
          defaultValue={project.description ?? ''}
          onBlur={(e) =>
            e.target.value !== (project.description ?? '') &&
            patch({ description: e.target.value || null })
          }
          placeholder="Add a description (Markdown)…"
          rows={6}
          className="mt-3 rounded-md text-sm leading-relaxed focus:bg-panel"
        />

        <Milestones projectId={project.id} milestones={milestones} onChange={refresh} />

        <div className="mt-6 border-t border-border pt-3">
          <div className="mb-2 flex h-6 items-center justify-between">
            <h2 className="text-xs font-medium text-muted-foreground">Issues</h2>
            <Button
              size="xs"
              variant="outline"
              onClick={() => setCreatingIssue({ milestoneId: '' })}
            >
              New issue
            </Button>
          </div>

          {issues?.length === 0 && !grouped && (
            <p className="text-sm text-muted-foreground">No issues in this project yet.</p>
          )}
          {issues &&
            groups.map(({ milestone, items }) =>
              // Empty milestones still get a header (and its "+"); an empty "No milestone" doesn't.
              !grouped || milestone || items.length ? (
                <section key={milestone?.id ?? ''}>
                  {grouped && (
                    <div className="flex h-8 items-center gap-2 rounded-md bg-panel px-2 text-sm font-medium">
                      <MilestoneIcon progress={milestone?.progress} />
                      <span className="min-w-0 truncate">{milestone?.name ?? 'No milestone'}</span>
                      <span className="text-muted-foreground">{items.length}</span>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            size="icon-xs"
                            variant="ghost"
                            className="ml-auto"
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
                    <IssueRow key={issue.id} issue={issue} />
                  ))}
                </section>
              ) : null,
            )}
        </div>
      </div>

      <aside className="flex flex-col gap-3 text-sm">
        <Field label="Status">
          <ProjectStatusPicker value={project.status} onChange={(status) => patch({ status })} />
        </Field>

        <Field label="Target date">
          <Input
            type="date"
            value={project.targetDate ?? ''}
            onChange={(e) => patch({ targetDate: e.target.value || null })}
          />
        </Field>

        <Button
          variant="destructive"
          onClick={() => confirm(`Delete ${project.name}?`) && remove.mutate({ id: project.id })}
          className="mt-4"
        >
          <Trash2 /> Delete project
        </Button>
      </aside>

      {creatingIssue && (
        <CreateIssueDialog
          defaultProjectId={project.id}
          defaultMilestoneId={creatingIssue.milestoneId || undefined}
          onClose={() => setCreatingIssue(null)}
        />
      )}
    </div>
  );
}

function IssueRow({ issue }: { issue: IssueListItem }) {
  return (
    <Link
      to={`/issue/${issue.identifier}`}
      className="flex h-9 items-center gap-2 border-b border-border/60 hover:bg-accent"
    >
      <PriorityIcon priority={issue.priority} />
      <StatusIcon type={issue.state.type} />
      <span className="w-14 shrink-0 font-mono text-xs text-muted-foreground">
        {issue.identifier}
      </span>
      <span className="min-w-0 flex-1 truncate">{issue.title}</span>
      {issue.dueDate && (
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground" title={issue.dueDate}>
          {formatMonthDay(issue.dueDate)}
        </span>
      )}
    </Link>
  );
}

/** The project's milestones: add, rename, re-date, delete, with each one's progress. */
function Milestones({
  projectId,
  milestones,
  onChange,
}: {
  projectId: string;
  milestones: MilestoneListItem[] | undefined;
  onChange: () => Promise<unknown>;
}) {
  const trpc = useTRPC();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');

  const create = useMutation(
    trpc.milestone.create.mutationOptions({
      onSuccess: async () => {
        setName('');
        await onChange();
      },
    }),
  );
  const update = useMutation(trpc.milestone.update.mutationOptions({ onSuccess: onChange }));
  const remove = useMutation(trpc.milestone.delete.mutationOptions({ onSuccess: onChange }));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim() && !create.isPending) create.mutate({ projectId, name });
  };

  return (
    <div className="mt-6 border-t border-border pt-3">
      <div className="mb-2 flex h-6 items-center justify-between">
        <h2 className="text-xs font-medium text-muted-foreground">Milestones</h2>
        {!adding && (
          <Button size="xs" variant="outline" onClick={() => setAdding(true)}>
            Add milestone
          </Button>
        )}
      </div>

      {milestones?.length === 0 && !adding && (
        <p className="text-sm text-muted-foreground">
          Break the project into milestones to track its phases.
        </p>
      )}

      {milestones?.map((m) => {
        const { total, completed } = m.progress;
        const percent = total ? Math.round((completed / total) * 100) : 0;
        return (
          // Keyed by name too, so a rename from elsewhere resets the uncontrolled field.
          <div
            key={`${m.id}:${m.name}`}
            className="group flex h-9 items-center gap-2 border-b border-border/60"
          >
            <MilestoneIcon progress={m.progress} />
            <InlineInput
              defaultValue={m.name}
              aria-label="Milestone name"
              onBlur={(e) => {
                const next = e.target.value.trim();
                if (next && next !== m.name) update.mutate({ id: m.id, patch: { name: next } });
                else e.target.value = m.name;
              }}
              className="h-7 min-w-0 flex-1 text-sm"
            />
            <span
              className="shrink-0 text-xs tabular-nums text-muted-foreground"
              title={`${completed} of ${total} issues completed`}
            >
              {percent}% · {completed}/{total}
            </span>
            <Input
              type="date"
              aria-label="Target date"
              value={m.targetDate ?? ''}
              onChange={(e) =>
                update.mutate({ id: m.id, patch: { targetDate: e.target.value || null } })
              }
              className="h-6 w-32 shrink-0 px-1.5 text-xs"
            />
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-label={`Delete ${m.name}`}
                  className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                  onClick={() =>
                    confirm(`Delete milestone ${m.name}? Its issues stay in the project.`) &&
                    remove.mutate({ id: m.id })
                  }
                >
                  <Trash2 />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Delete milestone</TooltipContent>
            </Tooltip>
          </div>
        );
      })}

      {adding && (
        <form onSubmit={submit} className="mt-2 flex items-center gap-2">
          <MilestoneIcon />
          <Input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Escape') return;
              setAdding(false);
              setName('');
            }}
            placeholder="Milestone name"
            className="flex-1"
          />
          <Button type="submit" size="sm" disabled={!name.trim() || create.isPending}>
            Add
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              setAdding(false);
              setName('');
            }}
          >
            Done
          </Button>
        </form>
      )}
      {create.error && <p className="mt-2 text-sm text-destructive">{create.error.message}</p>}
    </div>
  );
}
