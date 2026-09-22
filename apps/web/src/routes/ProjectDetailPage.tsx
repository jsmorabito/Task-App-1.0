import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PriorityIcon, StatusIcon } from '../components/Icons';
import { CreateIssueDialog } from '../components/CreateIssueDialog';
import { Field } from '../components/Field';
import { InlineInput, InlineTextarea } from '../components/InlineField';
import { ProjectStatusPicker } from '../components/IssuePickers';
import { useTabTitle } from '../lib/tabs';
import { useTRPC, type IssueListItem, type ProjectDetail } from '../lib/trpc';
import { formatMonthDay } from '../lib/dates';

export function ProjectDetailPage() {
  const trpc = useTRPC();
  const { id = '' } = useParams();
  const { data: project, isPending, error } = useQuery(trpc.project.get.queryOptions({ id }));
  // Fired in parallel with project.get, not gated behind it — this only needs the route's id,
  // which is already known, so nesting it inside ProjectView would waterfall two round trips
  // into one where only one is actually needed.
  const { data: issues } = useQuery(
    trpc.issue.list.queryOptions({ projectId: id }, { enabled: !!id }),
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
  return <ProjectView key={project.id} project={project} issues={issues} />;
}

function ProjectView({
  project,
  issues,
}: {
  project: ProjectDetail;
  issues: IssueListItem[] | undefined;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [creatingIssue, setCreatingIssue] = useState(false);
  useTabTitle(project.name);

  // Issues embed a denormalized `project` sub-object (name/status/...), so a rename, status
  // change, or delete here must also invalidate cached issue queries or they'd show stale data.
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries(trpc.project.pathFilter()),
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

        <div className="mt-6 border-t border-border pt-3">
          <div className="mb-2 flex h-6 items-center justify-between">
            <h2 className="text-xs font-medium text-muted-foreground">Issues</h2>
            <Button size="xs" variant="outline" onClick={() => setCreatingIssue(true)}>
              New issue
            </Button>
          </div>

          {issues?.length === 0 && (
            <p className="text-sm text-muted-foreground">No issues in this project yet.</p>
          )}
          {issues?.map((issue) => (
            <Link
              key={issue.id}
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
                <span
                  className="shrink-0 text-xs tabular-nums text-muted-foreground"
                  title={issue.dueDate}
                >
                  {formatMonthDay(issue.dueDate)}
                </span>
              )}
            </Link>
          ))}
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
        <CreateIssueDialog defaultProjectId={project.id} onClose={() => setCreatingIssue(false)} />
      )}
    </div>
  );
}
