import { useMutation, useQuery } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Loading } from '../components/Loading';
import { PickerField } from '../components/Picker';
import { Button } from '@/components/ui/button';
import { toast } from '../lib/toast';
import { useTRPC } from '../lib/trpc';
import { baseOf } from '../lib/workspacePath';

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
 * client then starts from a window that isn't signed in to it, so the page offers its link for the
 * browser. Always, on desktop: without a web app manifest that window can't be told from a tab. And
 * since the window can come back on an old request, it says when the app is connected already.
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
    // The connector's address: `/mcp/<slug>` settles the workspace.
    resource: params.get('resource') ?? undefined,
  };
  const check = useQuery(trpc.oauth.request.queryOptions(request, { retry: false }));
  // Offered by the server: the one in the connector's address, else all of theirs, the first suggested.
  const workspaces = check.data?.workspaces ?? [];
  const [picked, setPicked] = useState<string>();
  const workspace = workspaces.find((w) => w.slug === picked) ?? workspaces[0];
  const [leaving, setLeaving] = useState(false);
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
  const connected = !!workspace?.connected;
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
            <h1 className="mt-3 text-base font-semibold">Connect {name} to Tasker?</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              {name} will be able to read and change the tasks of one workspace: list, create and
              update issues, projects and initiatives, comment, and set reminders. Its changes show
              up in the inbox there. You can disconnect it anytime in that workspace's Settings.
            </p>
            {workspaces.length > 1 ? (
              <div className="mt-4">
                <div className="mb-1 text-xs text-muted-foreground">Workspace</div>
                <PickerField
                  label="Workspace"
                  value={workspace?.slug ?? ''}
                  options={workspaces.map((w) => ({ value: w.slug, label: w.name }))}
                  onChange={setPicked}
                  disabled={busy}
                />
                {!request.resource && (
                  // An app that doesn't say its address: a wrong pick is refused at /mcp/<workspace>.
                  <p className="mt-1 text-xs text-muted-foreground">
                    If the URL you gave {name} ends in a workspace's address, like /mcp/
                    {workspace?.slug}, pick that workspace.
                  </p>
                )}
              </div>
            ) : (
              <p className="mt-4 text-sm">
                Workspace: <span className="font-medium">{workspace?.name}</span>
              </p>
            )}
            {allow.error && (
              <p role="alert" className="mt-3 text-sm text-destructive">
                {allow.error.message}
              </p>
            )}
            {stranded ? (
              <p role="status" className="mt-3 text-sm">
                Approved here, but this window didn't go back to {name}. If {name} doesn't show
                Tasker as connected, start again from {name} and open this page in the browser where
                you're signed in to it.
              </p>
            ) : (
              connected &&
              !busy && (
                <div className="mt-3 rounded-md border border-border bg-raised p-3 text-sm">
                  <p>
                    {name} is already connected to {workspace?.name}. Unless you just chose to
                    connect it again, there's nothing to approve here.
                  </p>
                  <Button asChild className="mt-2" variant="outline">
                    <a href={`${baseOf(workspace!.slug)}/`}>Open {workspace!.name}</a>
                  </Button>
                </div>
              )
            )}
            <div className="mt-5 flex flex-col gap-2">
              <Button
                onClick={() => allow.mutate({ ...request, workspace: workspace?.slug })}
                disabled={busy}
              >
                {stranded
                  ? 'Approved'
                  : allow.isPending || allow.isSuccess
                    ? 'Connecting…'
                    : 'Allow'}
              </Button>
              <Button
                variant="outline"
                onClick={() => returnToClient({ error: 'access_denied' })}
                disabled={busy}
              >
                Deny
              </Button>
            </div>
            {!busy && (
              <p className="mt-4 text-xs text-muted-foreground phone:hidden">
                In the installed Tasker app, not your browser?{' '}
                <Button
                  variant="link"
                  className="h-auto p-0 text-xs"
                  onClick={() => copyLink(window.location.href)}
                >
                  Copy this link
                </Button>{' '}
                and open it where you're signed in to {name}, or it may not finish connecting.
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
