import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, Navigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { joinUrl, OneTimeLink } from '../components/PeopleSettings';
import { useRole, useSession, useWorkspaces } from '../lib/auth';
import { useTRPC } from '../lib/trpc';
import { StandalonePage } from './CreateWorkspacePage';

/** `/invite`: the step after creating a workspace. Later on, Settings → Workspace does the same and more. */
export function InvitePage() {
  const trpc = useTRPC();
  const session = useSession();
  const { isAdmin } = useRole();
  const { current } = useWorkspaces();
  const [email, setEmail] = useState('');
  // The newest first. Only here: the server keeps just a hash of each.
  const [links, setLinks] = useState<{ email: string; url: string }[]>([]);

  const invite = useMutation(
    trpc.user.invite.mutationOptions({
      meta: { errorToast: false }, // shown under the form
      onSuccess: ({ token }, { email: to }) => {
        setEmail('');
        // Inviting someone again replaces their earlier link.
        setLinks((old) => [
          { email: to, url: joinUrl(token) },
          ...old.filter((l) => l.email !== to),
        ]);
      },
    }),
  );

  if (!isAdmin || !session?.authEnabled) return <Navigate to="/" replace />;

  // What the server asks of an owner before the first invite (services/invites.ts).
  const missing = [
    !session.email && 'an email to sign in with',
    session.user?.name.toLowerCase() === 'me' && 'your name',
  ].filter(Boolean);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const to = email.trim().toLowerCase();
    if (to && !invite.isPending) invite.mutate({ email: to, role: 'member' });
  };

  return (
    <StandalonePage
      title={`Invite people to ${current?.name ?? 'your workspace'}`}
      hint="Create a link for each person and send it to them yourself."
    >
      {missing.length > 0 ? (
        <p className="rounded-lg border border-border bg-panel p-3 text-sm">
          Before you can invite people, set {missing.join(' and ')} in{' '}
          <Link to="/settings" replace className="text-primary hover:underline">
            Settings
          </Link>
          . Then invite them from its Workspace tab.
        </p>
      ) : (
        <>
          <form onSubmit={submit} className="flex gap-2">
            <Input
              type="email"
              autoFocus
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              aria-label="Email to invite"
              className="min-w-0 flex-1"
            />
            <Button type="submit" variant="outline" disabled={!email.trim() || invite.isPending}>
              Create link
            </Button>
          </form>
          {invite.error && (
            <p role="alert" className="mt-2 text-sm text-destructive">
              {invite.error.message}
            </p>
          )}
          {links.map((link) => (
            <OneTimeLink
              key={link.url}
              url={link.url}
              text={`For ${link.email}. It works once, for 7 days.`}
            />
          ))}
        </>
      )}
      <Button asChild variant={links.length ? 'default' : 'outline'} className="mt-6 w-full">
        <Link to="/" replace>
          {links.length ? `Open ${current?.name ?? 'workspace'}` : 'Skip for now'}
        </Link>
      </Button>
      <p className="mt-2 text-center text-xs text-muted-foreground">
        You can invite more people any time in Settings.
      </p>
    </StandalonePage>
  );
}
