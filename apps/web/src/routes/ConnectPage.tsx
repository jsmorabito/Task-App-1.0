import { useMutation, useQuery } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { Loading } from '../components/Loading';
import { Button } from '@/components/ui/button';
import { useTRPC } from '../lib/trpc';

/**
 * The OAuth consent screen. An MCP client (claude.ai's custom connector, the Claude apps) sends the
 * browser to the server's `/oauth/authorize`, which checks the request and redirects here with the
 * same query. It sits inside AuthGate, so the login screen comes first when signed out; the URL is
 * kept through it. Standalone, no Layout: it's a hand-off, not part of the app.
 */
export function ConnectPage() {
  const trpc = useTRPC();
  const [params] = useSearchParams();
  const request = {
    clientId: params.get('client_id') ?? '',
    redirectUri: params.get('redirect_uri') ?? '',
    codeChallenge: params.get('code_challenge') ?? '',
    codeChallengeMethod: params.get('code_challenge_method') ?? '',
    responseType: params.get('response_type') ?? '',
    state: params.get('state') ?? undefined,
  };
  const check = useQuery(trpc.oauth.request.queryOptions(request, { retry: false }));
  const [leaving, setLeaving] = useState(false);

  // Only once the server has confirmed the redirect URI belongs to this client.
  const returnToClient = (result: Record<string, string>) => {
    const url = new URL(request.redirectUri);
    for (const [key, value] of Object.entries(result)) url.searchParams.set(key, value);
    if (request.state) url.searchParams.set('state', request.state);
    setLeaving(true);
    window.location.assign(url.href);
  };

  const allow = useMutation(
    trpc.oauth.approve.mutationOptions({
      meta: { errorToast: false }, // shown on the card
      onSuccess: ({ code }) => returnToClient({ code }),
    }),
  );

  const name = check.data?.clientName ?? 'An app';
  const busy = allow.isPending || leaving;

  return (
    <div className="flex h-full items-center justify-center bg-background px-4">
      <div className="w-full max-w-sm rounded-lg border border-border bg-panel p-6">
        {check.isPending ? (
          <Loading />
        ) : check.error || check.data?.error ? (
          <>
            <h1 className="text-base font-semibold">Can't connect</h1>
            <p className="mt-2 text-sm text-destructive">
              {check.error?.message ?? 'The app sent an invalid request. Try connecting again.'}
            </p>
          </>
        ) : (
          <>
            <ShieldCheck className="size-6 text-primary" aria-hidden />
            <h1 className="mt-3 text-base font-semibold">Connect {name} to Tasks?</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              {name} will be able to read and change your tasks: list, create and update issues,
              projects and initiatives, comment, and set reminders. Its changes show up in your
              inbox. You can disconnect it anytime in Settings.
            </p>
            {allow.error && (
              <p role="alert" className="mt-3 text-sm text-destructive">
                {allow.error.message}
              </p>
            )}
            <div className="mt-5 flex flex-col gap-2">
              <Button onClick={() => allow.mutate(request)} disabled={busy}>
                {busy ? 'Connecting…' : 'Allow'}
              </Button>
              <Button
                variant="outline"
                onClick={() => returnToClient({ error: 'access_denied' })}
                disabled={busy}
              >
                Deny
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
