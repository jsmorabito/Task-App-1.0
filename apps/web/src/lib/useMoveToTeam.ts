import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { toast } from './toast';
import { useTRPC } from './trpc';

/**
 * Moves an issue to another team — the issue page's "…" menu and the command palette. A move gives
 * the issue a new identifier (`TSK-12` → `ENG-3`); the old one still resolves, but the address bar
 * (and a copied link) should show the new one, so a URL naming the old one is replaced.
 */
export function useMoveToTeam() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  // Read when the move lands, not when it started: the page may have changed in between.
  const location = useLocation();
  const path = useRef(location.pathname);
  path.current = location.pathname;

  const update = useMutation(
    trpc.issue.update.mutationOptions({ meta: { errorToast: "Couldn't move the issue" } }),
  );

  return (issue: { id: string; identifier: string }, teamId: string) =>
    update.mutate(
      { ref: issue.id, patch: { teamId } },
      {
        onSuccess: (moved) => {
          toast.success(`Moved to ${moved.team.name}`, { description: `Now ${moved.identifier}` });
          // Milestone progress counts issues; inbox rows show identifiers, and its split view finds
          // the previewed row by one.
          void queryClient.invalidateQueries(trpc.issue.pathFilter());
          void queryClient.invalidateQueries(trpc.milestone.pathFilter());
          void queryClient.invalidateQueries(trpc.inbox.pathFilter());

          const segments = path.current.split('/');
          const at = segments.findIndex(
            (s) => decodeURIComponent(s).toUpperCase() === issue.identifier,
          );
          if (at < 0) return;
          queryClient.setQueryData(trpc.issue.get.queryKey({ ref: moved.identifier }), moved);
          segments[at] = moved.identifier;
          navigate(segments.join('/'), { replace: true });
        },
      },
    );
}
