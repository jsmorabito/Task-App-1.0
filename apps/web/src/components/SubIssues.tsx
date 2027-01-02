import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useTRPC, type IssueDetail } from '../lib/trpc';
import { StatusIcon } from './Icons';

/**
 * Sub-issues: the children of an issue (`issues.parentId`), listed under its description
 * with a done / total count and an inline composer. A sub-issue starts in its parent's team,
 * project and milestone. The composer stays open after Enter so several can be typed in a row.
 */
export function SubIssues({ issue }: { issue: IssueDetail }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const create = useMutation(
    trpc.issue.create.mutationOptions({
      meta: { errorToast: "Couldn't create sub-issue" },
      onSuccess: async () => {
        setTitle('');
        inputRef.current?.focus();
        await queryClient.invalidateQueries(trpc.issue.pathFilter());
      },
    }),
  );

  const submit = () => {
    const t = title.trim();
    if (!t || create.isPending) return;
    create.mutate({
      title: t,
      parentRef: issue.id,
      teamId: issue.teamId,
      projectId: issue.projectId ?? undefined,
      milestoneId: issue.milestoneId ?? undefined,
    });
  };

  const counted = issue.children.filter((c) => c.state.type !== 'canceled');
  const done = counted.filter((c) => c.state.type === 'completed').length;

  if (!adding && issue.children.length === 0) {
    return (
      <Button
        variant="ghost"
        size="sm"
        className="mt-4 text-muted-foreground"
        onClick={() => setAdding(true)}
      >
        <Plus /> Add sub-issues
      </Button>
    );
  }

  return (
    <div className="mt-5">
      <div className="mb-1.5 flex h-6 items-center gap-2">
        <h2 className="text-xs font-medium text-muted-foreground">Sub-issues</h2>
        <span className="text-xs text-muted-foreground">
          {done}/{counted.length}
        </span>
        <Button
          variant="ghost"
          size="icon-xs"
          className="ml-auto"
          aria-label="Add sub-issue"
          onClick={() => setAdding(true)}
        >
          <Plus />
        </Button>
      </div>
      {issue.children.map((c) => (
        <Link
          key={c.id}
          to={`/issue/${c.identifier}`}
          className="flex h-8 items-center gap-2 rounded-md px-2 hover:bg-accent"
        >
          <StatusIcon type={c.state.type} />
          <span className="shrink-0 font-mono text-xs text-muted-foreground">{c.identifier}</span>
          <span className={c.state.type === 'completed' ? 'text-muted-foreground' : undefined}>
            {c.title}
          </span>
        </Link>
      ))}
      {adding && (
        <div className="flex h-8 items-center gap-2 px-2">
          <StatusIcon type="backlog" />
          <Input
            ref={inputRef}
            autoFocus
            value={title}
            disabled={create.isPending}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                submit();
              } else if (e.key === 'Escape') {
                e.stopPropagation();
                setTitle('');
                setAdding(false);
              }
            }}
            onBlur={() => !title.trim() && setAdding(false)}
            placeholder="Sub-issue title — Enter to add, Esc to close"
            className="h-7 border-none bg-transparent px-0 shadow-none focus-visible:ring-0"
          />
        </div>
      )}
    </div>
  );
}
