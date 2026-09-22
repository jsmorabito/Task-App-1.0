import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Box, ExternalLink, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { StatusIcon } from '../components/Icons';
import { PickerField, type PickerOption } from '../components/Picker';
import { PriorityPicker, StatusPicker } from '../components/IssuePickers';
import { useTRPC, type IssueDetail } from '../lib/trpc';

export function IssueDetailPage() {
  const trpc = useTRPC();
  const { ref = '' } = useParams();
  const { data: issue, isPending, error } = useQuery(trpc.issue.get.queryOptions({ ref }));

  if (isPending) return <p className="p-6 text-sm text-muted-foreground">Loading…</p>;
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
  const [comment, setComment] = useState('');
  const [newLabel, setNewLabel] = useState('');

  const { data: projects } = useQuery(trpc.project.list.queryOptions());

  const refresh = () => queryClient.invalidateQueries(trpc.issue.pathFilter());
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

  const patch = (p: Parameters<typeof update.mutate>[0]['patch']) =>
    update.mutate({ ref: issue.id, patch: p });
  const labelNames = issue.labels.map((l) => l.name);
  const projectOptions: PickerOption<string>[] = [
    { value: '', label: 'No project', icon: <Box /> },
    ...(projects ?? []).map((p) => ({ value: p.id, label: p.name, icon: <Box /> })),
  ];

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

        <input
          defaultValue={issue.title}
          onBlur={(e) => {
            const title = e.target.value.trim();
            if (title && title !== issue.title) patch({ title });
          }}
          className="w-full bg-transparent text-xl font-semibold tracking-tight outline-none"
        />

        <textarea
          defaultValue={issue.description ?? ''}
          onBlur={(e) =>
            e.target.value !== (issue.description ?? '') &&
            patch({ description: e.target.value || null })
          }
          placeholder="Add a description (Markdown)…"
          rows={10}
          className="mt-3 w-full resize-y rounded-md bg-transparent text-sm leading-relaxed outline-none placeholder:text-muted-foreground focus:bg-panel"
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
          <h2 className="mb-2 text-xs font-medium text-muted-foreground">Activity</h2>
          {issue.comments.map((c) => (
            <div
              key={c.id}
              className="mb-2 rounded-md border border-border bg-panel px-3 py-2 text-sm"
            >
              <div className="mb-1 text-xs text-muted-foreground">
                {c.source === 'user' ? 'You' : c.source} · {c.createdAt.toLocaleString()}
              </div>
              <p className="whitespace-pre-wrap">{c.body}</p>
            </div>
          ))}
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
          <Input
            type="date"
            value={issue.dueDate ?? ''}
            onChange={(e) => patch({ dueDate: e.target.value || null })}
          />
        </Field>

        <Field label="Project">
          <PickerField
            value={issue.projectId ?? ''}
            options={projectOptions}
            // The issue carries its own project, so this is right while the list loads, if it
            // fails to load, and if the project is missing from it.
            fallback={{
              value: issue.project?.id ?? '',
              label: issue.project?.name ?? 'No project',
              icon: <Box />,
            }}
            onChange={(projectId) => patch({ projectId: projectId || null })}
            placeholder="Set project…"
          />
        </Field>

        <Field label="Labels">
          <div className="mb-2 flex flex-wrap gap-1.5">
            {issue.labels.map((l) => (
              <span
                key={l.id}
                className="flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-xs"
              >
                {l.name}
                <button
                  onClick={() => patch({ labels: labelNames.filter((n) => n !== l.name) })}
                  className="text-muted-foreground hover:text-foreground"
                  aria-label={`Remove ${l.name}`}
                >
                  <X size={11} />
                </button>
              </span>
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
                <span className="rounded bg-raised px-1.5 py-0.5 font-mono text-muted-foreground">
                  {l.source.split(':')[0]}
                </span>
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

        <Button
          variant="destructive"
          onClick={() => confirm(`Delete ${issue.identifier}?`) && remove.mutate({ ref: issue.id })}
          className="mt-4"
        >
          <Trash2 /> Delete issue
        </Button>
      </aside>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1 text-xs font-medium text-muted-foreground">{label}</div>
      {children}
    </div>
  );
}
