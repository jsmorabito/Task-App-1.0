import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight, ExternalLink, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Textarea } from '@/components/ui/textarea';
import { StatusIcon } from '../components/Icons';
import { Field } from '../components/Field';
import { IssueActivity } from '../components/IssueActivity';
import { InlineInput, InlineTextarea } from '../components/InlineField';
import { Loading } from '../components/Loading';
import {
  MilestonePicker,
  PriorityPicker,
  ProjectPicker,
  StatusPicker,
} from '../components/IssuePickers';
import { useTabTitle } from '../lib/tabs';
import { useTRPC, type IssueDetail, type RouterInputs } from '../lib/trpc';
import { useIsPhone } from '../lib/useViewport';
import { IssuePhoneView } from './IssuePhoneView';

export type IssuePatch = RouterInputs['issue']['update']['patch'];

export function IssueDetailPage() {
  const trpc = useTRPC();
  const { ref = '' } = useParams();
  const { data: issue, isPending, error } = useQuery(trpc.issue.get.queryOptions({ ref }));

  if (isPending) return <Loading className="p-6" />;
  if (error) {
    return (
      <div className="p-6 text-sm">
        <p className="text-destructive">{error.message}</p>
        <Link to="/" className="text-primary hover:underline">
          Back to all issues
        </Link>
      </div>
    );
  }
  // Keyed by id so switching issues resets the uncontrolled title/description fields.
  return <IssueView key={issue.id} issue={issue} />;
}

function IssueView({ issue }: { issue: IssueDetail }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const isPhone = useIsPhone();
  const [comment, setComment] = useState('');
  const [newLabel, setNewLabel] = useState('');
  useTabTitle(`${issue.identifier} ${issue.title}`);

  // Milestone progress counts issues, so any issue change can move it.
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries(trpc.issue.pathFilter()),
      queryClient.invalidateQueries(trpc.milestone.pathFilter()),
    ]);
  const update = useMutation(trpc.issue.update.mutationOptions({ onSuccess: refresh }));
  const remove = useMutation(
    trpc.issue.delete.mutationOptions({
      onSuccess: async () => {
        await refresh();
        navigate('/');
      },
    }),
  );
  const addComment = useMutation(
    trpc.issue.addComment.mutationOptions({
      onSuccess: () => {
        setComment('');
        return refresh();
      },
    }),
  );

  const patch = (p: IssuePatch) => update.mutate({ ref: issue.id, patch: p });
  const labelNames = issue.labels.map((l) => l.name);
  const confirmDelete = () =>
    confirm(`Delete ${issue.identifier}?`) && remove.mutate({ ref: issue.id });

  if (isPhone) {
    return (
      <IssuePhoneView
        issue={issue}
        patch={patch}
        onDelete={confirmDelete}
        onComment={(body) => addComment.mutateAsync({ ref: issue.id, body })}
        commenting={addComment.isPending}
      />
    );
  }

  return (
    <div className="mx-auto grid max-w-5xl grid-cols-[1fr_15rem] gap-8 px-6 py-5">
      <div className="min-w-0">
        <div className="mb-2 flex h-6 items-center gap-2 text-xs text-muted-foreground">
          <Link to="/" className="hover:text-foreground">
            Issues
          </Link>
          <span>/</span>
          <span className="font-mono">{issue.identifier}</span>
        </div>

        <InlineInput
          defaultValue={issue.title}
          onBlur={(e) => {
            const title = e.target.value.trim();
            if (title && title !== issue.title) patch({ title });
          }}
          className="text-xl font-semibold tracking-tight md:text-xl"
        />

        <InlineTextarea
          defaultValue={issue.description ?? ''}
          onBlur={(e) =>
            e.target.value !== (issue.description ?? '') &&
            patch({ description: e.target.value || null })
          }
          placeholder="Add a description (Markdown)…"
          rows={10}
          className="mt-3 rounded-md text-sm leading-relaxed focus:bg-panel"
        />

        {issue.children.length > 0 && (
          <div className="mt-5">
            <h2 className="mb-1.5 text-xs font-medium text-muted-foreground">Sub-issues</h2>
            {issue.children.map((c) => (
              <Link
                key={c.id}
                to={`/issue/${c.identifier}`}
                className="flex h-8 items-center gap-2 rounded-md px-2 hover:bg-accent"
              >
                <StatusIcon type={c.state.type} />
                <span className="font-mono text-xs text-muted-foreground">{c.identifier}</span>
                {c.title}
              </Link>
            ))}
          </div>
        )}

        <div className="mt-6 border-t border-border pt-3">
          <h2 className="mb-3 text-xs font-medium text-muted-foreground">Activity</h2>
          <IssueActivity issue={issue} />
          <Textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Leave a comment…"
            rows={3}
          />
          <Button
            onClick={() => addComment.mutate({ ref: issue.id, body: comment })}
            disabled={!comment.trim() || addComment.isPending}
            className="mt-2"
          >
            Comment
          </Button>
        </div>
      </div>

      <aside className="flex flex-col gap-3 text-sm">
        <Field label="Status">
          <StatusPicker
            teamId={issue.teamId}
            stateId={issue.stateId}
            state={issue.state}
            onChange={(stateId) => patch({ stateId })}
          />
        </Field>

        <Field label="Priority">
          <PriorityPicker value={issue.priority} onChange={(priority) => patch({ priority })} />
        </Field>

        <Field label="Due date">
          <div className="flex gap-2">
            <Input
              type="date"
              autoComplete="off"
              value={issue.dueDate ?? ''}
              onChange={(e) =>
                // A time only means something alongside a date.
                patch(
                  e.target.value ? { dueDate: e.target.value } : { dueDate: null, dueTime: null },
                )
              }
              className="min-w-0 flex-1"
            />
            {issue.dueDate && (
              <div className="relative w-28 shrink-0">
                <Input
                  type="time"
                  autoComplete="off"
                  value={issue.dueTime ?? ''}
                  onChange={(e) => patch({ dueTime: e.target.value || null })}
                  className={issue.dueTime ? 'pr-6' : undefined}
                  aria-label="Due time"
                />
                {issue.dueTime && (
                  <button
                    type="button"
                    aria-label="Clear due time"
                    onClick={() => patch({ dueTime: null })}
                    className="absolute inset-y-0 right-1 flex items-center text-muted-foreground"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>
        </Field>

        <Field label="Project">
          {/* The field opens the picker; the arrow (shown on hover/focus) opens the project. */}
          <div className="group/project flex items-center gap-1">
            <div className="min-w-0 flex-1">
              <ProjectPicker
                projectId={issue.projectId ?? ''}
                project={issue.project}
                onChange={(projectId) => patch({ projectId: projectId || null })}
              />
            </div>
            {issue.projectId && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    asChild
                    variant="ghost"
                    size="icon-sm"
                    className="shrink-0 opacity-0 transition-opacity group-hover/project:opacity-100 group-focus-within/project:opacity-100 focus-visible:opacity-100"
                  >
                    <Link to={`/project/${issue.projectId}`} aria-label="Open project">
                      <ChevronRight />
                    </Link>
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Open project</TooltipContent>
              </Tooltip>
            )}
          </div>
        </Field>

        {issue.projectId && (
          <Field label="Milestone">
            <MilestonePicker
              // Keyed so moving the issue to another project drops the old project's list.
              key={issue.projectId}
              projectId={issue.projectId}
              milestoneId={issue.milestoneId ?? ''}
              milestone={issue.milestone}
              onChange={(milestoneId) => patch({ milestoneId: milestoneId || null })}
            />
          </Field>
        )}

        <Field label="Labels">
          <div className="mb-2 flex flex-wrap gap-1.5">
            {issue.labels.map((l) => (
              <Badge key={l.id} variant="outline">
                {l.name}
                <button
                  onClick={() => patch({ labels: labelNames.filter((n) => n !== l.name) })}
                  className="text-muted-foreground hover:text-foreground"
                  aria-label={`Remove ${l.name}`}
                >
                  <X size={11} />
                </button>
              </Badge>
            ))}
          </div>
          <Input
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || !newLabel.trim()) return;
              patch({ labels: [...labelNames, newLabel.trim()] });
              setNewLabel('');
            }}
            placeholder="Add label…"
          />
        </Field>

        {issue.links.length > 0 && (
          <Field label="Linked from">
            {issue.links.map((l) => (
              <div key={l.id} className="flex items-center gap-1.5 text-xs">
                <Badge variant="outline" className="rounded-sm border-none bg-raised font-mono">
                  {l.source.split(':')[0]}
                </Badge>
                {l.url && (
                  <a
                    href={l.url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex min-w-0 items-center gap-1 text-primary hover:underline"
                  >
                    <span className="truncate">{l.url}</span>
                    <ExternalLink size={11} className="shrink-0" />
                  </a>
                )}
              </div>
            ))}
          </Field>
        )}

        <Button variant="destructive" onClick={confirmDelete} className="mt-4">
          <Trash2 /> Delete issue
        </Button>
      </aside>
    </div>
  );
}
