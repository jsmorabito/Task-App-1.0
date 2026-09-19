import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { PriorityIcon, StatusIcon } from '../components/Icons';
import { PRIORITIES } from '../lib/meta';
import { useTRPC, type IssueDetail } from '../lib/trpc';
import { buttonCls, inputCls, primaryButtonCls } from '../lib/ui';

export function IssueDetailPage() {
  const trpc = useTRPC();
  const { ref = '' } = useParams();
  const { data: issue, isPending, error } = useQuery(trpc.issue.get.queryOptions({ ref }));

  if (isPending) return <p className="p-6 text-sm text-muted">Loading…</p>;
  if (error) {
    return (
      <div className="p-6 text-sm">
        <p className="text-red-400">{error.message}</p>
        <Link to="/" className="text-accent hover:underline">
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

  const { data: states } = useQuery(trpc.state.list.queryOptions({ teamId: issue.teamId }));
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

  return (
    <div className="mx-auto grid max-w-5xl grid-cols-[1fr_16rem] gap-8 px-6 py-6">
      <div className="min-w-0">
        <div className="mb-3 flex items-center gap-2 text-xs text-muted">
          <Link to="/" className="hover:text-fg">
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
          className="w-full bg-transparent text-2xl font-semibold tracking-tight outline-none"
        />

        <textarea
          defaultValue={issue.description ?? ''}
          onBlur={(e) =>
            e.target.value !== (issue.description ?? '') &&
            patch({ description: e.target.value || null })
          }
          placeholder="Add a description (Markdown)…"
          rows={10}
          className="mt-4 w-full resize-y rounded-md bg-transparent text-sm leading-relaxed outline-none placeholder:text-muted focus:bg-panel"
        />

        {issue.children.length > 0 && (
          <div className="mt-6">
            <h2 className="mb-2 text-xs font-medium uppercase tracking-wide text-muted">
              Sub-issues
            </h2>
            {issue.children.map((c) => (
              <Link
                key={c.id}
                to={`/issue/${c.identifier}`}
                className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-raised"
              >
                <StatusIcon type={c.state.type} color={c.state.color} />
                <span className="font-mono text-xs text-muted">{c.identifier}</span>
                {c.title}
              </Link>
            ))}
          </div>
        )}

        <div className="mt-8 border-t border-border pt-4">
          <h2 className="mb-3 text-xs font-medium uppercase tracking-wide text-muted">Activity</h2>
          {issue.comments.map((c) => (
            <div key={c.id} className="mb-3 rounded-md border border-border bg-panel p-3 text-sm">
              <div className="mb-1 text-xs text-muted">
                {c.source === 'user' ? 'You' : c.source} · {c.createdAt.toLocaleString()}
              </div>
              <p className="whitespace-pre-wrap">{c.body}</p>
            </div>
          ))}
          <textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Leave a comment…"
            rows={3}
            className={inputCls}
          />
          <button
            onClick={() => addComment.mutate({ ref: issue.id, body: comment })}
            disabled={!comment.trim() || addComment.isPending}
            className={`${primaryButtonCls} mt-2`}
          >
            Comment
          </button>
        </div>
      </div>

      <aside className="flex flex-col gap-4 text-sm">
        <Field label="Status">
          <div className="flex items-center gap-2">
            <StatusIcon type={issue.state.type} color={issue.state.color} />
            <select
              value={issue.stateId}
              onChange={(e) => patch({ stateId: e.target.value })}
              className={inputCls}
            >
              {states?.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        </Field>

        <Field label="Priority">
          <div className="flex items-center gap-2">
            <PriorityIcon priority={issue.priority} />
            <select
              value={issue.priority}
              onChange={(e) => patch({ priority: Number(e.target.value) })}
              className={inputCls}
            >
              {PRIORITIES.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
        </Field>

        <Field label="Due date">
          <input
            type="date"
            value={issue.dueDate ?? ''}
            onChange={(e) => patch({ dueDate: e.target.value || null })}
            className={inputCls}
          />
        </Field>

        <Field label="Project">
          <select
            value={issue.projectId ?? ''}
            onChange={(e) => patch({ projectId: e.target.value || null })}
            className={inputCls}
          >
            <option value="">No project</option>
            {projects?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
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
                  className="text-muted hover:text-fg"
                  aria-label={`Remove ${l.name}`}
                >
                  <X size={11} />
                </button>
              </span>
            ))}
          </div>
          <input
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || !newLabel.trim()) return;
              patch({ labels: [...labelNames, newLabel.trim()] });
              setNewLabel('');
            }}
            placeholder="Add label…"
            className={inputCls}
          />
        </Field>

        {issue.links.length > 0 && (
          <Field label="Linked from">
            {issue.links.map((l) => (
              <div key={l.id} className="flex items-center gap-1.5 text-xs">
                <span className="rounded bg-raised px-1.5 py-0.5 font-mono text-muted">
                  {l.source.split(':')[0]}
                </span>
                {l.url && (
                  <a
                    href={l.url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex min-w-0 items-center gap-1 text-accent hover:underline"
                  >
                    <span className="truncate">{l.url}</span>
                    <ExternalLink size={11} className="shrink-0" />
                  </a>
                )}
              </div>
            ))}
          </Field>
        )}

        <button
          onClick={() => confirm(`Delete ${issue.identifier}?`) && remove.mutate({ ref: issue.id })}
          className={`${buttonCls} mt-4 justify-center text-red-400`}
        >
          <Trash2 size={14} /> Delete issue
        </button>
      </aside>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1 text-xs font-medium uppercase tracking-wide text-muted">{label}</div>
      {children}
    </div>
  );
}
