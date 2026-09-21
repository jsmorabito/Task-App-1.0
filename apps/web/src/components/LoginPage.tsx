import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { LoginError, SESSION_KEY, login } from '../lib/auth';
import { inputCls, primaryButtonCls } from '../lib/ui';

function messageFor(error: Error): string {
  if (error instanceof LoginError && error.retryAfterSeconds) {
    const minutes = Math.max(1, Math.ceil(error.retryAfterSeconds / 60));
    return `Too many attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`;
  }
  return error.message;
}

export function LoginPage() {
  const queryClient = useQueryClient();
  const [password, setPassword] = useState('');

  const signIn = useMutation({
    mutationFn: login,
    onSuccess: async () => {
      queryClient.setQueryData(SESSION_KEY, { authEnabled: true, authenticated: true });
      // Anything that failed as UNAUTHORIZED while signed out should load fresh.
      await queryClient.invalidateQueries();
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (password && !signIn.isPending) signIn.mutate(password);
  };

  return (
    <div className="flex h-full items-center justify-center bg-bg px-6">
      <form onSubmit={submit} className="w-full max-w-sm">
        <h1 className="mb-1 text-xl font-semibold tracking-tight">Tasks</h1>
        <p className="mb-6 text-sm text-muted">Sign in to continue.</p>

        {/* Lets password managers file the login under a name; there's only one account. */}
        <input
          type="text"
          name="username"
          autoComplete="username"
          defaultValue="owner"
          tabIndex={-1}
          aria-hidden
          className="sr-only"
        />

        <label
          htmlFor="password"
          className="mb-1 block text-xs font-medium uppercase tracking-wide text-muted"
        >
          Password
        </label>
        <input
          id="password"
          type="password"
          name="password"
          autoComplete="current-password"
          autoFocus
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className={inputCls}
        />

        {signIn.error && (
          <p role="alert" className="mt-3 text-sm text-danger">
            {messageFor(signIn.error)}
          </p>
        )}

        <button
          type="submit"
          disabled={!password || signIn.isPending}
          className={`${primaryButtonCls} mt-4 w-full justify-center`}
        >
          {signIn.isPending ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </div>
  );
}
