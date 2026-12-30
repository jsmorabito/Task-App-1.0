import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { LabeledInput, SignedOutForm } from '../components/LoginPage';
import { Loading } from '../components/Loading';
import {
  authErrorText,
  describeLink,
  joinWorkspace,
  resetPassword,
  signedIn,
  useSession,
} from '../lib/auth';

/** Keep in step with MIN_PASSWORD_LENGTH in the server's auth-core.ts, which enforces it. */
export const MIN_PASSWORD_LENGTH = 12;

/**
 * Where invite and password-reset links lead: `/join#<token>`. Outside AuthGate, since whoever opens
 * one can't sign in yet. The token is in the fragment, which browsers never send, so it stays out of
 * server logs; the page posts it instead.
 */
export function JoinPage() {
  const token = useLocation().hash.slice(1);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const current = useSession()?.user;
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
  const invite = link.data?.kind === 'invite';

  const submit = useMutation({
    mutationFn: () =>
      invite ? joinWorkspace({ token, name, password }) : resetPassword({ token, password }),
    meta: { errorToast: false }, // shown under the fields
    onSuccess: async () => {
      await signedIn(queryClient);
      navigate('/', { replace: true });
    },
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
            <Link to="/">Go to Tasks</Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <SignedOutForm
      hint={
        <>
          {invite ? 'Create your account for ' : 'Choose a new password for '}
          <span className="font-medium text-foreground">{link.data.email}</span>.
          {current && ` This signs ${current.name} out of this browser.`}
        </>
      }
      error={submit.error}
      submitLabel={invite ? 'Join' : 'Save password'}
      pending={submit.isPending}
      disabled={password.length < MIN_PASSWORD_LENGTH || (invite && !name.trim())}
      onSubmit={() => submit.mutate()}
    >
      {/* So password managers save the new password under the right account. */}
      <input
        type="email"
        name="email"
        autoComplete="username"
        value={link.data.email}
        readOnly
        tabIndex={-1}
        aria-hidden
        className="sr-only"
      />
      {invite && (
        <LabeledInput
          id="name"
          label="Your name"
          name="name"
          autoComplete="name"
          autoFocus
          maxLength={60}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      )}
      <LabeledInput
        id="new-password"
        label={invite ? 'Password' : 'New password'}
        hint={`At least ${MIN_PASSWORD_LENGTH} characters. A few words work well.`}
        type="password"
        name="new-password"
        autoComplete="new-password"
        autoFocus={!invite}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
    </SignedOutForm>
  );
}
