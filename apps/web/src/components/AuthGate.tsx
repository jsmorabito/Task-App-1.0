import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { SESSION_KEY, fetchSession } from '../lib/auth';
import { buttonCls } from '../lib/ui';
import { LoginPage } from './LoginPage';

/** Shows the app, or the login screen when the server wants a sign-in and there isn't one. */
export function AuthGate({ children }: { children: ReactNode }) {
  const { data, error, isPending, refetch, isFetching } = useQuery({
    queryKey: SESSION_KEY,
    queryFn: fetchSession,
    retry: false,
    staleTime: Infinity,
  });

  // Blank (not a spinner) while checking: it's a few milliseconds, and a flash of UI is worse.
  if (isPending) return <div className="h-full bg-bg" />;

  if (error) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-bg px-6 text-center">
        <p className="text-sm text-danger">{error.message}</p>
        <button onClick={() => refetch()} disabled={isFetching} className={buttonCls}>
          {isFetching ? 'Retrying…' : 'Try again'}
        </button>
      </div>
    );
  }

  if (data.authEnabled && !data.authenticated) return <LoginPage />;
  return <>{children}</>;
}
