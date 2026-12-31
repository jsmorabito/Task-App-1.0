import type { AppRouter } from '@task-app/server/trpc';
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createTRPCClient,
  httpBatchLink,
  httpLink,
  splitLink,
  TRPCClientError,
} from '@trpc/client';
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import superjson from 'superjson';
import { App } from './App';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import './index.css';
import { NO_WORKSPACE, SESSION_KEY, showLogin } from './lib/auth';
import { ErrorBoundary } from './components/ErrorBoundary';
import { installFileDropGuard } from './lib/fileDrops';
import { installPixelCursors } from './lib/pixelCursors';
import { installPixelImages } from './lib/pixelImages';
import { initTheme } from './lib/theme';
import { toastMutationError } from './lib/toast';
import { isLive } from './lib/liveQueries';
import { TRPCProvider } from './lib/trpc';
import { basePath, redirectOldLink, workspaceHeaders } from './lib/workspace';

initTheme();
installPixelCursors();
installPixelImages();
installFileDropGuard();

function Root() {
  const [queryClient] = useState(() => {
    // A session that expires (or is revoked) mid-use surfaces as UNAUTHORIZED from any call;
    // flip to the login screen instead of leaving the UI full of errors.
    const unauthorized = (error: unknown) =>
      error instanceof TRPCClientError && error.data?.code === 'UNAUTHORIZED';
    const onError = (error: unknown) => {
      if (unauthorized(error)) {
        showLogin(client);
      }
      // Removed from this workspace while using it: ask again who they are here, and the gate says so.
      if (error instanceof TRPCClientError && error.message === NO_WORKSPACE) {
        void client.invalidateQueries({ queryKey: SESSION_KEY });
      }
    };
    const client: QueryClient = new QueryClient({
      queryCache: new QueryCache({ onError }),
      mutationCache: new MutationCache({
        onError: (error, _variables, _context, mutation) => {
          onError(error);
          // A failed change is never silent: a toast, unless the mutation shows its own error (a
          // form) or it's the expired session (the login screen says that).
          if (!unauthorized(error)) toastMutationError(error, mutation.meta);
        },
        // The sidebar's favorites show names and statuses that almost any change can touch
        // (rename, status, trash, delete). One small query, so refresh it after every write. The
        // triage queues and counts likewise: any status change, a duplicate mark or a comment (which
        // wakes a snoozed issue) can move an issue in or out of them, and a rule run can leave a
        // conflict on a triage rule.
        onSettled: (_data, _error, _variables, _context, mutation) =>
          mutation.meta?.refreshFavorites === false
            ? undefined
            : Promise.all([
                client.invalidateQueries({ queryKey: [['favorite', 'list']] }),
                client.invalidateQueries({ queryKey: [['triage']] }),
                // A rule's conflict line is written when an issue enters triage.
                client.invalidateQueries({ queryKey: [['triageRule']] }),
              ]),
      }),
      defaultOptions: {
        queries: {
          staleTime: 10_000,
          // Other people change these too, and nothing tells the browser: ask again now and then.
          // Only what is on screen, and not while the window is hidden.
          refetchInterval: (query) => (isLive(query.queryKey) ? 30_000 : false),
          // Retry flaky network errors, but never an answer that won't change: retrying a 401
          // just delays the login screen by the length of the backoff (~7s).
          retry: (failureCount, error) =>
            failureCount < 3 &&
            !(
              error instanceof TRPCClientError &&
              ['UNAUTHORIZED', 'FORBIDDEN', 'NOT_FOUND', 'BAD_REQUEST'].includes(error.data?.code)
            ),
        },
      },
    });
    return client;
  });
  const [trpcClient] = useState(() =>
    createTRPCClient<AppRouter>({
      links: [
        // Triage suggestions wait on a language model (over a minute with a local one): sent on their
        // own, so they never hold up the queries batched with them. The agent's status may too: the server
        // can have to ask the `claude` command (seconds), and every page load wants to know.
        splitLink({
          condition: (op) => op.path === 'triage.suggestions' || op.path === 'agent.status',
          true: httpLink({ url: '/trpc', transformer: superjson, headers: workspaceHeaders }),
          false: httpBatchLink({ url: '/trpc', transformer: superjson, headers: workspaceHeaders }),
        }),
      ],
    }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      <TRPCProvider trpcClient={trpcClient} queryClient={queryClient}>
        <BrowserRouter basename={basePath}>
          <TooltipProvider>
            <ErrorBoundary>
              <App />
            </ErrorBoundary>
            <Toaster />
          </TooltipProvider>
        </BrowserRouter>
      </TRPCProvider>
    </QueryClientProvider>
  );
}

if (!redirectOldLink()) {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <Root />
    </StrictMode>,
  );
}
