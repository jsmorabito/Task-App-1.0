import { useMutation, useQueryClient } from '@tanstack/react-query';
import { RotateCcw, Trash2 } from 'lucide-react';
import { Link, useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { cn } from 'cn';
import { useRole } from '../lib/auth';
import { formatMonthDay, toISODate } from '../lib/dates';
import { useTRPC } from '../lib/trpc';

/** Restore / delete-for-good for one issue in the trash; shared by the issue pages and /trash. */
export function useTrashActions() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  // A restore puts the issue back in lists, the inbox and milestone progress.
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries(trpc.issue.pathFilter()),
      queryClient.invalidateQueries(trpc.milestone.pathFilter()),
      queryClient.invalidateQueries(trpc.inbox.pathFilter()),
    ]);
  const restore = useMutation(trpc.issue.restore.mutationOptions({ onSuccess: refresh }));
  const purge = useMutation(trpc.issue.purge.mutationOptions({ onSuccess: refresh }));
  return {
    restore: (id: string) => restore.mutateAsync({ ref: id }),
    /** Asks first: this one can't be undone. Resolves to whether it happened. */
    purge: async (issue: { id: string; identifier: string }) => {
      if (!confirm(`Delete ${issue.identifier} for good? This can't be undone.`)) return false;
      await purge.mutateAsync({ ref: issue.id });
      return true;
    },
    pending: restore.isPending || purge.isPending,
  };
}

/** "Oct 30" for the day an issue in the trash will be deleted for good. */
export const formatPurgeDate = (purgeAt: Date) => formatMonthDay(toISODate(purgeAt));

/** Tops an issue page while the issue is in the trash (the page below it is inert). */
export function TrashedBanner({
  issue,
  className,
}: {
  issue: { id: string; identifier: string; purgeAt: Date | null };
  className?: string;
}) {
  const { isAdmin } = useRole();
  const navigate = useNavigate();
  const { restore, purge, pending } = useTrashActions();
  return (
    <div
      role="status"
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border bg-panel px-3 py-2 text-sm',
        className,
      )}
    >
      <Trash2 className="size-3.5 shrink-0 text-destructive" />
      <p className="min-w-56 flex-1">
        This issue is in the{' '}
        <Link to="/trash" className="text-primary hover:underline">
          trash
        </Link>
        {issue.purgeAt && <>. It will be deleted for good on {formatPurgeDate(issue.purgeAt)}</>}.
      </p>
      <div className="flex gap-2">
        <Button size="sm" disabled={pending} onClick={() => void restore(issue.id)}>
          <RotateCcw /> Restore
        </Button>
        {isAdmin && (
          <Button
            size="sm"
            variant="outline"
            disabled={pending}
            onClick={async () => (await purge(issue)) && navigate('/trash', { replace: true })}
          >
            Delete for good
          </Button>
        )}
      </div>
    </div>
  );
}
