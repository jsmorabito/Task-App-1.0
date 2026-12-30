import { useMutation, useQueryClient } from '@tanstack/react-query';
import { RotateCcw, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { cn } from 'cn';
import { useRole } from '../lib/auth';
import { toast } from '../lib/toast';
import { useTRPC, useTRPCClient } from '../lib/trpc';
import { ConfirmDialog } from './ConfirmDialog';
import { formatPurgeDate } from './TrashedBanner';

type TrashedProject = { id: string; name: string };

/** What a project's trashing touches: issues leave and come back, initiatives list it. */
export function useRefreshProjects() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries(trpc.project.pathFilter()),
      queryClient.invalidateQueries(trpc.issue.pathFilter()),
      queryClient.invalidateQueries(trpc.milestone.pathFilter()),
      queryClient.invalidateQueries(trpc.initiative.pathFilter()),
    ]);
}

/**
 * Restores a project through the plain client rather than a mutation hook: the delete toast's
 * Undo is clicked after the page that deleted the project has gone.
 */
export function useRestoreProject() {
  const client = useTRPCClient();
  const refresh = useRefreshProjects();
  return (project: TrashedProject) =>
    client.project.restore.mutate({ id: project.id }).then(refresh, (error: unknown) => {
      toast.error("Couldn't restore the project", { description: String(error) });
    });
}

/**
 * Restore / delete-for-good for projects in the trash (the Trash page and a trashed project's
 * page). Deleting for good asks first, in `dialog`, which the caller renders.
 */
export function useProjectTrashActions({ onPurged }: { onPurged?: () => void } = {}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const refresh = useRefreshProjects();
  // The target outlives `open`, so the title doesn't go blank while the dialog animates closed.
  const [purging, setPurging] = useState<TrashedProject | null>(null);
  const [open, setOpen] = useState(false);
  const ask = (project: TrashedProject) => {
    setPurging(project);
    setOpen(true);
  };
  const restore = useMutation(
    trpc.project.restore.mutationOptions({
      meta: { errorToast: "Couldn't restore the project" },
      onSuccess: refresh,
    }),
  );
  const purge = useMutation(
    trpc.project.purge.mutationOptions({
      meta: { errorToast: "Couldn't delete the project" },
      onSuccess: async (_, { id }) => {
        setOpen(false);
        onPurged?.();
        // Gone for good: a refetch of its page would only 404.
        queryClient.removeQueries(trpc.project.get.queryFilter({ id }));
        await refresh();
      },
    }),
  );
  return {
    restore: (project: TrashedProject) => restore.mutate({ id: project.id }),
    purge: ask,
    pending: restore.isPending || purge.isPending,
    dialog: (
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`Delete "${purging?.name}" for good?`}
        description="Its milestones, updates and comments are deleted with it. This can't be undone."
        confirmLabel="Delete for good"
        pending={purge.isPending}
        onConfirm={() => purging && purge.mutate({ id: purging.id })}
      />
    ),
  };
}

/** Tops a project's page while it is in the trash, in place of its tabs. */
export function ProjectTrashedBanner({
  project,
  className,
}: {
  project: TrashedProject & { purgeAt: Date | null };
  className?: string;
}) {
  const { isAdmin } = useRole();
  const navigate = useNavigate();
  const { restore, purge, pending, dialog } = useProjectTrashActions({
    onPurged: () => navigate('/trash', { replace: true }),
  });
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
        This project is in the{' '}
        <Link to="/trash" className="text-primary hover:underline">
          trash
        </Link>
        {project.purgeAt && (
          <>. It will be deleted for good on {formatPurgeDate(project.purgeAt)}</>
        )}
        .
      </p>
      <div className="flex gap-2">
        <Button size="sm" disabled={pending} onClick={() => restore(project)}>
          <RotateCcw /> Restore
        </Button>
        {isAdmin && (
          <Button size="sm" variant="outline" disabled={pending} onClick={() => purge(project)}>
            Delete for good
          </Button>
        )}
      </div>
      {dialog}
    </div>
  );
}
