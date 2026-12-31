import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MoreHorizontal } from 'lucide-react';
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { SETTINGS_TITLE } from '../lib/settingsPages';
import { useTRPC, type RouterOutputs } from '../lib/trpc';
import { AgentMarkdown } from './AgentPanel';
import { ConfirmDialog } from './ConfirmDialog';
import { joinUrl, OneTimeLink } from './PeopleSettings';

type Account = RouterOutputs['server']['overview']['accounts'][number];

const STATUS: Record<RouterOutputs['server']['updates']['status'], string> = {
  off: 'Not checking for updates',
  failed: "Couldn't check for updates",
  current: 'Up to date',
  outdated: 'Update available',
};

const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;

/** Which version this server runs, and what is new in the releases since. */
function VersionInfo() {
  const trpc = useTRPC();
  const { data } = useQuery(trpc.server.updates.queryOptions());
  if (!data) return null;
  const newest = data.newer[0];
  return (
    <div className="mb-6">
      <h3 className="mb-1.5 text-xs font-medium text-muted-foreground">Version</h3>
      <div className="rounded-md border border-border px-3 py-2 text-sm">
        <p>
          Tasker {data.current}
          <span className="ml-2 text-xs text-muted-foreground">{STATUS[data.status]}</span>
        </p>
        {newest && (
          <>
            <p className="mt-2 font-medium">Tasker {newest.version} is out</p>
            <p className="text-muted-foreground">
              To install it, run <code className="text-xs">./taskapp update</code> in the{' '}
              <code className="text-xs">selfhost</code> folder on the server. It makes a backup
              first.
            </p>
            {data.newer.map((r) => (
              <details key={r.version} open={r === newest} className="mt-3">
                <summary className="cursor-pointer text-muted-foreground">
                  What's new in {r.version}
                </summary>
                <div className="mt-2">
                  <AgentMarkdown text={r.notes} />
                  <a
                    href={r.url}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-2 inline-block text-primary underline"
                  >
                    See it on GitHub
                  </a>
                </div>
              </details>
            ))}
          </>
        )}
      </div>
    </div>
  );
}

/** Settings → Server, for whoever runs it: every workspace and account, never what is in them. */
export function ServerSection() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { data, error } = useQuery(trpc.server.overview.queryOptions());
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: trpc.server.pathKey() }),
      queryClient.invalidateQueries({ queryKey: trpc.user.pathKey() }),
      queryClient.invalidateQueries({ queryKey: trpc.assignee.pathKey() }),
    ]);
  const [link, setLink] = useState<{ url: string; text: string } | null>(null);
  // The target outlives `confirming`, so the title doesn't go blank while the dialog closes.
  const [target, setTarget] = useState<Account | null>(null);
  const [confirming, setConfirming] = useState(false);

  const suspend = useMutation(
    trpc.server.suspend.mutationOptions({
      meta: { errorToast: "Couldn't suspend the account" },
      onSuccess: () => {
        setConfirming(false);
        setLink(null);
        return refresh();
      },
    }),
  );
  const restore = useMutation(
    trpc.server.restore.mutationOptions({
      meta: { errorToast: "Couldn't restore the account" },
      onSuccess: refresh,
    }),
  );
  const reset = useMutation(
    trpc.server.resetLink.mutationOptions({ meta: { errorToast: "Couldn't create the link" } }),
  );

  return (
    <section className="mt-10">
      <h1 className={SETTINGS_TITLE}>Server</h1>
      <p className="mt-1 mb-6 text-sm text-muted-foreground">
        Only you see this, because you run the server. You can't open a workspace you weren't
        invited to.
      </p>
      <VersionInfo />
      {error && <p className="text-sm text-destructive">Couldn't load: {error.message}</p>}

      <h3 className="mb-1.5 text-xs font-medium text-muted-foreground">Workspaces</h3>
      <ul className="mb-4 divide-y divide-border rounded-md border border-border">
        {data?.workspaces.map((w) => (
          <li key={w.id} className="flex min-h-9 items-center gap-2 px-3 py-1">
            <span className="min-w-0 flex-1 truncate">
              {w.name}
              {w.ownerEmail && (
                <span className="ml-2 text-xs text-muted-foreground">{w.ownerEmail}</span>
              )}
            </span>
            <span className="shrink-0 text-xs text-muted-foreground">
              {count(w.members, 'member')}
            </span>
          </li>
        ))}
      </ul>

      <h3 className="mb-1.5 text-xs font-medium text-muted-foreground">Accounts</h3>
      <ul className="divide-y divide-border rounded-md border border-border">
        {data?.accounts.map((a) => (
          <li key={a.id} className="flex min-h-9 items-center gap-2 px-3 py-1">
            <span className="min-w-0 flex-1 truncate">
              {a.email ?? 'No email yet'}
              {a.isServerOwner && <span className="text-muted-foreground"> (you)</span>}
            </span>
            <span className="shrink-0 text-xs text-muted-foreground">
              {a.suspendedAt ? 'Suspended' : count(a.workspaces, 'workspace')}
            </span>
            {a.isServerOwner ? (
              <span className="size-6" />
            ) : (
              <AccountMenu
                account={a}
                onReset={() =>
                  reset.mutate(
                    { id: a.id },
                    {
                      onSuccess: ({ token }) =>
                        setLink({
                          url: joinUrl(token),
                          text: `Send this link to ${a.email} to choose a new password. It works once, for 24 hours.`,
                        }),
                    },
                  )
                }
                onSuspend={() => {
                  setTarget(a);
                  setConfirming(true);
                }}
                onRestore={() => restore.mutate({ id: a.id })}
              />
            )}
          </li>
        ))}
      </ul>
      {link && <OneTimeLink key={link.url} {...link} />}

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Suspend ${target?.email}?`}
        description="They are signed out right away and can't open any workspace. Workspaces they own keep working for the other members. You can restore the account later."
        confirmLabel="Suspend"
        pending={suspend.isPending}
        onConfirm={() => target && suspend.mutate({ id: target.id })}
      />
    </section>
  );
}

function AccountMenu({
  account,
  onReset,
  onSuspend,
  onRestore,
}: {
  account: Account;
  onReset: () => void;
  onSuspend: () => void;
  onRestore: () => void;
}) {
  // The dialog opens once the menu has closed: its focus return would otherwise dismiss it.
  const suspending = useRef(false);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${account.email}`}>
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="min-w-48"
        onCloseAutoFocus={(e) => {
          if (!suspending.current) return;
          e.preventDefault();
          suspending.current = false;
          onSuspend();
        }}
      >
        {account.suspendedAt ? (
          <DropdownMenuItem onSelect={onRestore}>Restore</DropdownMenuItem>
        ) : (
          <>
            <DropdownMenuItem onSelect={onReset}>Create password reset link</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => (suspending.current = true)}>
              Suspend…
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
