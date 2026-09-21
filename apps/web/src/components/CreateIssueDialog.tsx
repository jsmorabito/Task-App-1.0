import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Sparkles } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { PRIORITIES } from '../lib/meta';
import { useTRPC } from '../lib/trpc';
import { buttonCls, inputCls, primaryButtonCls } from '../lib/ui';

export function CreateIssueDialog({
  defaultTeamKey,
  defaultDueDate,
  onClose,
}: {
  defaultTeamKey?: string;
  /** `YYYY-MM-DD`, e.g. when opened from a day column on the week board. */
  defaultDueDate?: string;
  onClose: () => void;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { data: teams } = useQuery(trpc.team.list.queryOptions());

  const [teamKey, setTeamKey] = useState(defaultTeamKey ?? '');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState(0);
  const [dueDate, setDueDate] = useState(defaultDueDate ?? '');
  const [labels, setLabels] = useState('');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const create = useMutation(
    trpc.issue.create.mutationOptions({
      onSuccess: async () => {
        await queryClient.invalidateQueries(trpc.issue.pathFilter());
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
        setDueDate(r.dueDate ?? '');
        setLabels(r.labels.join(', '));
      },
    }),
  );

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (!title.trim() || create.isPending) return;
    create.mutate({
      teamKey: teamKey || undefined,
      title,
      description: description || undefined,
      priority,
      dueDate: dueDate || undefined,
      labels: labels
        .split(',')
        .map((l) => l.trim())
        .filter(Boolean),
    });
  };

  const error = create.error ?? fill.error;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 pt-[15vh]"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <form
        onSubmit={submit}
        onKeyDown={(e) => (e.metaKey || e.ctrlKey) && e.key === 'Enter' && submit()}
        className="w-full max-w-xl rounded-xl border border-border bg-panel p-4 shadow-2xl"
      >
        <input
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Issue title — or describe it loosely and click ✨"
          className="w-full bg-transparent text-lg outline-none placeholder:text-muted"
        />
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Description (Markdown)"
          rows={4}
          className="mt-2 w-full resize-none bg-transparent text-sm outline-none placeholder:text-muted"
        />

        <div className="mt-3 grid grid-cols-2 gap-2">
          <select
            value={priority}
            onChange={(e) => setPriority(Number(e.target.value))}
            className={inputCls}
          >
            {PRIORITIES.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
          <input
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            className={inputCls}
          />
          <input
            value={labels}
            onChange={(e) => setLabels(e.target.value)}
            placeholder="Labels, comma separated"
            className={inputCls}
          />
          {teams && teams.length > 1 && (
            <select
              value={teamKey}
              onChange={(e) => setTeamKey(e.target.value)}
              className={inputCls}
            >
              <option value="">{teams[0]!.name} (default)</option>
              {teams.map((t) => (
                <option key={t.id} value={t.key}>
                  {t.name}
                </option>
              ))}
            </select>
          )}
        </div>

        {error && <p className="mt-3 text-sm text-danger">{error.message}</p>}

        <div className="mt-4 flex items-center justify-between">
          <button
            type="button"
            onClick={() => title.trim() && fill.mutate({ text: title })}
            disabled={!title.trim() || fill.isPending}
            className={buttonCls}
            title="Fill the fields from your text using the local LLM"
          >
            <Sparkles size={14} /> {fill.isPending ? 'Thinking…' : 'Fill with AI'}
          </button>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className={buttonCls}>
              Cancel
            </button>
            <button
              type="submit"
              disabled={!title.trim() || create.isPending}
              className={primaryButtonCls}
            >
              {create.isPending ? 'Creating…' : 'Create issue'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
