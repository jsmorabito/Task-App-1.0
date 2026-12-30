import { useMutation, useQuery } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Loading } from '../components/Loading';
import { Button } from '@/components/ui/button';
import { toast } from '../lib/toast';
import { useTRPC } from '../lib/trpc';

/** Opened as an installed app (Safari's Add to Dock, a Home Screen app), not a browser tab. */
const inInstalledApp = () =>
  window.matchMedia('(display-mode: standalone)').matches ||
  (navigator as { standalone?: boolean }).standalone === true;

const copyLink = (url: string) =>
  navigator.clipboard.writeText(url).then(
    () => toast('Link copied'),
    () => toast("Couldn't copy the link"),
  );

/**
 * The OAuth consent screen. An MCP client (claude.ai's custom connector, the Claude apps) sends the
 * browser to the server's `/oauth/authorize`, which checks the request and redirects here with the
 * same query. It sits inside AuthGate, so the login screen comes first when signed out; the URL is
 * kept through it. Standalone, no Layout: it's a hand-off, not part of the app.
 *
 * macOS opens links to this site in the installed web app when there is one. The way back to the
 * client then starts from a window that isn't signed in to it, so the page says to use the browser.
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
  const [installed] = useState(inInstalledApp);
  // Still here a few seconds after leaving: the hand-back opened elsewhere, or nowhere.
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(() => setStuck(true), 5000);
    return () => clearTimeout(timer);
  }, [leaving]);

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
  const stranded = stuck && allow.isSuccess;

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
            {stranded ? (
              <p role="status" className="mt-3 text-sm">
                Approved here, but this window didn't go back to {name}. If {name} doesn't show
                Tasks as connected, start again from {name} and open this page in the browser where
                you're signed in to it.
              </p>
            ) : (
              installed && (
                <div className="mt-3 rounded-md border border-border bg-raised p-3 text-sm">
                  <p>
                    This opened in the installed Tasks app. {name} may not be able to finish from
                    here: copy the link and open it in the browser where you're signed in to {name}.
                  </p>
                  <Button
                    className="mt-2"
                    variant="outline"
                    onClick={() => copyLink(window.location.href)}
                  >
                    Copy link
                  </Button>
                </div>
              )
            )}
            <div className="mt-5 flex flex-col gap-2">
              <Button onClick={() => allow.mutate(request)} disabled={busy}>
                {stranded ? 'Approved' : busy ? 'Connecting…' : 'Allow'}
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
