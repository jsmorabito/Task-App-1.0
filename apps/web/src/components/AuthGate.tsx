import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { fetchSession, logout, SESSION_KEY, signedOut, useSession } from '../lib/auth';
import { homeWorkspace, openWorkspace, rememberWorkspace, workspaceSlug } from '../lib/workspace';
import { baseOf } from '../lib/workspacePath';
import { LoginPage } from './LoginPage';
import { CreateWorkspaceDialog } from './WorkspaceSwitcher';

/**
 * Shows the app, or the login screen when the server wants a sign-in and there isn't one, or that the
 * workspace in the address isn't one of theirs.
 */
export function AuthGate({ children }: { children: ReactNode }) {
  const { data, error, isPending, refetch, isFetching } = useQuery({
    queryKey: SESSION_KEY,
    queryFn: fetchSession,
    retry: false,
    staleTime: Infinity,
  });

  const inside = !!data?.user;
  useEffect(() => {
    if (inside) rememberWorkspace();
  }, [inside]);

  // Blank (not a spinner) while checking: it's a few milliseconds, and a flash of UI is worse.
  if (isPending) return <div className="h-full bg-background" />;

  if (error) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-background px-6 text-center">
        <p className="text-sm text-destructive">{error.message}</p>
        <Button variant="outline" onClick={() => refetch()} disabled={isFetching}>
          {isFetching ? 'Retrying…' : 'Try again'}
        </Button>
      </div>
    );
  }

  if (data.authEnabled && !data.authenticated) return <LoginPage />;
  if (workspaceSlug !== null && !data.user) return <NoAccess />;
  return <>{children}</>;
}

/** One page for a workspace that doesn't exist and one they aren't in: it doesn't say which. */
function NoAccess() {
  const queryClient = useQueryClient();
  const session = useSession();
  const [creating, setCreating] = useState(false);
  const signOut = useMutation({ mutationFn: logout, onSuccess: () => signedOut(queryClient) });
  return (
    <div className="flex h-full items-center justify-center bg-background px-6">
      <div className="w-full max-w-sm">
        <h1 className="mb-1 text-xl font-semibold tracking-tight">
          {workspaceSlug === null ? 'No workspace yet' : 'Page not found'}
        </h1>
        <p className="mb-4 text-sm text-muted-foreground">
          {workspaceSlug === null
            ? "You aren't in any workspace. Open an invite link, or create your own."
            : `There is no such workspace, or you don't have access to it${
                session?.email ? ` as ${session.email}` : ''
              }.`}
        </p>
        <div className="flex flex-col items-start gap-2">
          {session?.workspaces.map((w) => (
            <Button key={w.slug} variant="outline" asChild>
              <a href={`${baseOf(w.slug)}/`}>Open {w.name}</a>
            </Button>
          ))}
          {session?.workspaces.length === 0 && (
            <Button onClick={() => setCreating(true)}>Create workspace</Button>
          )}
          {session?.authEnabled && (
            <Button variant="ghost" onClick={() => signOut.mutate()} disabled={signOut.isPending}>
              Sign out
            </Button>
          )}
        </div>
      </div>
      {creating && <CreateWorkspaceDialog onClose={() => setCreating(false)} />}
    </div>
  );
}

/** The app opened without a page (`/`): on to the workspace last used here. */
export function OpenHome() {
  const workspaces = useSession()?.workspaces;
  useEffect(() => {
    const slug = workspaces && homeWorkspace(workspaces);
    if (slug) openWorkspace(slug, { replace: true });
  }, [workspaces]);
  if (workspaces?.length === 0) return <NoAccess />;
  return <div className="h-full bg-background" />;
}
