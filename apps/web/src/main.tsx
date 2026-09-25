import type { AppRouter } from '@task-app/server/trpc';
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createTRPCClient, httpBatchLink, TRPCClientError } from '@trpc/client';
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import superjson from 'superjson';
import { App } from './App';
import { TooltipProvider } from '@/components/ui/tooltip';
import './index.css';
import { SESSION_KEY } from './lib/auth';
import { installPixelCursors } from './lib/pixelCursors';
import { initTheme } from './lib/theme';
import { TRPCProvider } from './lib/trpc';

initTheme();
installPixelCursors();

function Root() {
  const [queryClient] = useState(() => {
    // A session that expires (or is revoked) mid-use surfaces as UNAUTHORIZED from any call;
    // flip to the login screen instead of leaving the UI full of errors.
    const onError = (error: unknown) => {
      if (error instanceof TRPCClientError && error.data?.code === 'UNAUTHORIZED') {
        client.setQueryData(SESSION_KEY, { authEnabled: true, authenticated: false });
      }
    };
    const client: QueryClient = new QueryClient({
      queryCache: new QueryCache({ onError }),
      mutationCache: new MutationCache({ onError }),
      defaultOptions: {
        queries: {
          staleTime: 10_000,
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
      links: [httpBatchLink({ url: '/trpc', transformer: superjson })],
    }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      <TRPCProvider trpcClient={trpcClient} queryClient={queryClient}>
        <BrowserRouter>
          <TooltipProvider>
            <App />
          </TooltipProvider>
        </BrowserRouter>
      </TRPCProvider>
    </QueryClientProvider>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
