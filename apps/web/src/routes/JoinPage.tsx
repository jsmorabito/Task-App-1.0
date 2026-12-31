import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useLocation } from 'react-router';
import { Button } from '@/components/ui/button';
import { LabeledInput, SignedOutForm } from '../components/LoginPage';
import { Loading } from '../components/Loading';
import {
  authErrorText,
  describeLink,
  joinWorkspace,
  LoginError,
  logout,
  resetPassword,
  useSession,
} from '../lib/auth';
import { openWorkspace } from '../lib/workspace';

/** Keep in step with MIN_PASSWORD_LENGTH in the server's auth-core.ts, which enforces it. */
export const MIN_PASSWORD_LENGTH = 12;

/**
 * Where invite and password-reset links lead: `/join#<token>`. Outside AuthGate, since whoever opens
 * one may have no account yet. The token is in the fragment, which browsers never send, so it stays
 * out of server logs; the page posts it instead. An invite is accepted with the account its email has,
 * if any: with one click when signed in as that person, else with their password.
 */
export function JoinPage() {
  const token = useLocation().hash.slice(1);
  const current = useSession();
  const link = useQuery({
    // Not under a tRPC key; never refetched, so a used-up link doesn't flash an error on the way out.
    queryKey: ['auth', 'link', token],
    queryFn: () => describeLink(token),
    retry: false,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  // Once the server said the account's name is taken in this workspace.
  const [askName, setAskName] = useState(false);

  const submit = useMutation({
    mutationFn: async () => {
      if (link.data?.kind !== 'invite') {
        await resetPassword({ token, password });
        return null;
      }
      const { workspace } = await joinWorkspace({
        token,
        name: name.trim() || undefined,
        password: password || undefined,
      });
      return workspace;
    },
    meta: { errorToast: false }, // shown under the fields
    onError: (error) => {
      if (error instanceof LoginError && error.needsName) setAskName(true);
    },
    // A full page load: nothing cached for whoever used this browser before may show.
    onSuccess: (slug) =>
      slug ? openWorkspace(slug, { replace: true }) : window.location.replace('/'),
  });
  const signOut = useMutation({
    mutationFn: logout,
    onSuccess: () => link.refetch(),
  });

  if (link.isPending) return <Loading className="p-6" />;

  if (link.error) {
    return (
      <div className="flex h-full items-center justify-center bg-background px-6">
        <div className="w-full max-w-sm">
          <h1 className="mb-1 text-xl font-semibold tracking-tight">This link doesn't work</h1>
          <p role="alert" className="mb-4 text-sm text-muted-foreground">
            {authErrorText(link.error)}
          </p>
          <Button variant="outline" asChild>
            <a href="/">Go to Tasker</a>
          </Button>
        </div>
      </div>
    );
  }

  const { kind, email, workspace, hasAccount, signedIn } = link.data;
  const invite = kind === 'invite';
  const strong = (text: string | null) => (
    <span className="font-medium break-words text-foreground">{text}</span>
  );

  if (invite && signedIn === 'other') {
    return (
      <SignedOutForm
        hint={
          <>
            This invite to {strong(workspace)} is for {strong(email)}, but you're signed in
            {current?.email && <> as {strong(current.email)}</>}.
          </>
        }
        error={signOut.error}
        submitLabel="Sign out and continue"
        pending={signOut.isPending || link.isFetching}
        disabled={false}
        onSubmit={() => signOut.mutate()}
      >
        {null}
      </SignedOutForm>
    );
  }

  const newPassword = !invite || !hasAccount;
  const needsPassword = newPassword || signedIn !== 'same';
  const needsName = invite && (!hasAccount || askName);
  // Joining is one click: the page keeps showing it while the workspace loads.
  const busy = submit.isPending || submit.isSuccess;

  return (
    <SignedOutForm
      hint={
        !invite ? (
          <>
            Choose a new password for {strong(email)}.
            {signedIn === 'other' &&
              ` This signs ${current?.email ?? 'the current account'} out of this browser.`}
          </>
        ) : !hasAccount ? (
          <>
            Create your account for {strong(email)} to join {strong(workspace)}.
          </>
        ) : signedIn === 'same' ? (
          <>
            Join {strong(workspace)} as {strong(email)}?
          </>
        ) : (
          <>
            Sign in as {strong(email)} to join {strong(workspace)}.
          </>
        )
      }
      error={submit.error}
      submitLabel={!invite ? 'Save password' : 'Join'}
      pending={busy}
      disabled={
        (newPassword && password.length < MIN_PASSWORD_LENGTH) ||
        (needsPassword && !password) ||
        (needsName && !name.trim())
      }
      onSubmit={() => submit.mutate()}
    >
      {needsPassword && (
        // So password managers use the right account.
        <input
          type="email"
          name="email"
          autoComplete="username"
          value={email}
          readOnly
          tabIndex={-1}
          aria-hidden
          className="sr-only"
        />
      )}
      {needsName && (
        <LabeledInput
          id="name"
          label={hasAccount ? `Your name in ${workspace}` : 'Your name'}
          name="name"
          autoComplete="name"
          autoFocus
          maxLength={60}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      )}
      {needsPassword && (
        <LabeledInput
          id="new-password"
          label={!invite ? 'New password' : 'Password'}
          hint={
            newPassword
              ? `At least ${MIN_PASSWORD_LENGTH} characters. A few words work well.`
              : undefined
          }
          type="password"
          name={newPassword ? 'new-password' : 'password'}
          autoComplete={newPassword ? 'new-password' : 'current-password'}
          autoFocus={!needsName}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      )}
    </SignedOutForm>
  );
}
