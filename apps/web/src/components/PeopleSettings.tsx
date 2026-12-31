import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { Check, Copy, MoreHorizontal } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import {
  authErrorText,
  changeEmail,
  changePassword,
  logout,
  SESSION_KEY,
  signedOut,
  useSession,
  useWorkspaces,
} from '../lib/auth';
import { formatMonthDay, toISODate } from '../lib/dates';
import { SETTINGS_TITLE } from '../lib/settingsPages';
import { toast } from '../lib/toast';
import { useTRPC } from '../lib/trpc';
import { MIN_PASSWORD_LENGTH } from '../routes/JoinPage';
import { AssigneeIcon } from './AssigneeIcon';
import { ConfirmDialog } from './ConfirmDialog';
import { LabeledInput } from './LoginPage';
import { PickerField } from './Picker';

type InviteRole = 'admin' | 'member';

const ROLE_LABEL = { owner: 'Owner', admin: 'Admin', member: 'Member' } as const;
const ROLES: { value: InviteRole; label: string }[] = [
  { value: 'member', label: 'Member' },
  { value: 'admin', label: 'Admin' },
];

/** Where invite and reset links lead: outside any workspace. */
export const joinUrl = (token: string) => `${window.location.origin}/join#${token}`;

/** An owner without a name gets one from their email with the first invite (the server's `nameOwner`). */
export function ownerNamed(queryClient: QueryClient, name: string | null) {
  if (!name) return;
  toast(`Others will see you as ${name}`, { description: 'Change it any time in Settings.' });
  // It is in the session, the people, the pickers and on issues.
  void queryClient.invalidateQueries();
}

type Person = { id: string; name: string; role: keyof typeof ROLE_LABEL };

/** Settings → People, for the owner and admins: who has access, and links to let others in. */
export function PeopleSection() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const session = useSession();
  const { current } = useWorkspaces();
  const { data: people, error } = useQuery(trpc.user.list.queryOptions());
  const { data: invites } = useQuery(trpc.user.invites.queryOptions());
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: trpc.user.pathKey() }),
      // Pickers don't offer someone without access.
      queryClient.invalidateQueries({ queryKey: trpc.assignee.pathKey() }),
    ]);

  const [email, setEmail] = useState('');
  const [role, setRole] = useState<InviteRole>('member');
  // Shown once: the server keeps only a hash of it.
  const [link, setLink] = useState<{ url: string; text: string } | null>(null);

  const invite = useMutation(
    trpc.user.invite.mutationOptions({
      meta: { errorToast: false }, // shown under the form
      onSuccess: ({ token, named }, { email: to }) => {
        ownerNamed(queryClient, named);
        setEmail('');
        setLink({
          url: joinUrl(token),
          text: `Send this link to ${to}. It works once, for 7 days.`,
        });
        return refresh();
      },
    }),
  );
  const revoke = useMutation(
    trpc.user.revokeInvite.mutationOptions({
      meta: { errorToast: "Couldn't revoke the invite" },
      onSuccess: () => {
        setLink(null);
        return refresh();
      },
    }),
  );
  const reset = useMutation(
    trpc.user.resetLink.mutationOptions({ meta: { errorToast: "Couldn't create the link" } }),
  );
  const changeRole = useMutation(
    trpc.user.setRole.mutationOptions({
      meta: { errorToast: "Couldn't change the role" },
      // Including one's own: an admin can step down, and then this section goes away.
      onSuccess: () =>
        Promise.all([refresh(), queryClient.invalidateQueries({ queryKey: SESSION_KEY })]),
    }),
  );
  const deactivate = useMutation(
    trpc.user.deactivate.mutationOptions({
      meta: { errorToast: "Couldn't remove them" },
      onSuccess: () => {
        setConfirming(false);
        return refresh();
      },
    }),
  );
  const reactivate = useMutation(
    trpc.user.reactivate.mutationOptions({
      meta: { errorToast: "Couldn't restore them" },
      onSuccess: refresh,
    }),
  );
  // The target outlives `confirming`, so the title doesn't go blank while the dialog closes.
  const [target, setTarget] = useState<Person | null>(null);
  const [confirming, setConfirming] = useState(false);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (email.trim() && !invite.isPending) invite.mutate({ email: email.trim(), role });
  };

  return (
    <section className="mt-10">
      <h1 className={SETTINGS_TITLE}>People</h1>
      <p className="mt-1 mb-6 text-sm text-muted-foreground">
        Who is in {current?.name}. Everyone here sees and edits all its teams and issues. Admins
        also manage people and delete things for good.
      </p>
      {error && <p className="text-sm text-destructive">Couldn't load people: {error.message}</p>}

      <ul className="mb-3 divide-y divide-border rounded-md border border-border">
        {people?.map((p) => (
          <li key={p.id} className="flex min-h-9 items-center gap-2 px-3 py-1">
            <AssigneeIcon kind="person" />
            <span className="min-w-0 flex-1 truncate">
              {p.name}
              {p.id === session?.user?.id && <span className="text-muted-foreground"> (you)</span>}
              {p.email && <span className="ml-2 text-xs text-muted-foreground">{p.email}</span>}
            </span>
            <span className="shrink-0 text-xs text-muted-foreground">
              {p.deactivatedAt ? 'Removed' : p.suspendedAt ? 'Suspended' : ROLE_LABEL[p.role]}
            </span>
            {p.role === 'owner' ? (
              <span className="size-6" />
            ) : (
              <PersonMenu
                person={p}
                active={!p.deactivatedAt}
                suspended={!!p.suspendedAt}
                self={p.id === session?.user?.id}
                onRole={(next) => changeRole.mutate({ id: p.id, role: next })}
                onReset={() =>
                  reset.mutate(
                    { id: p.id },
                    {
                      onSuccess: ({ token }) =>
                        setLink({
                          url: joinUrl(token),
                          text: `Send this link to ${p.name} to choose a new password. It works once, for 24 hours.`,
                        }),
                    },
                  )
                }
                onDeactivate={() => {
                  setTarget(p);
                  setConfirming(true);
                }}
                onReactivate={() => reactivate.mutate({ id: p.id })}
              />
            )}
          </li>
        ))}
        {invites?.map((i) => (
          <li key={i.id} className="flex min-h-9 items-center gap-2 px-3 py-1">
            <AssigneeIcon kind={null} />
            <span className="min-w-0 flex-1 truncate text-muted-foreground">{i.email}</span>
            <span className="shrink-0 text-xs text-muted-foreground">
              Invited{i.role === 'admin' ? ' as admin' : ''} · until{' '}
              {formatMonthDay(toISODate(i.expiresAt))}
            </span>
            <Button
              variant="ghost"
              size="sm"
              disabled={revoke.isPending}
              onClick={() => revoke.mutate({ id: i.id })}
            >
              Revoke
            </Button>
          </li>
        ))}
      </ul>

      {!session?.authEnabled ? (
        <p className="text-sm text-muted-foreground">
          Sign-in is off on this server, so everyone who can open it is you. Set{' '}
          <code className="font-mono text-xs">OWNER_PASSWORD_HASH</code> to invite people.
        </p>
      ) : (
        <form className="flex flex-col gap-2 sm:flex-row" onSubmit={submit}>
          <Input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@example.com"
            aria-label="Email to invite"
            className="sm:max-w-64"
          />
          <div className="sm:w-32">
            <PickerField label="Role" value={role} options={ROLES} onChange={setRole} />
          </div>
          <Button type="submit" variant="outline" disabled={!email.trim() || invite.isPending}>
            Create invite link
          </Button>
        </form>
      )}
      {invite.error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {invite.error.message}
        </p>
      )}
      {link && <OneTimeLink key={link.url} {...link} />}

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Remove ${target?.name} from ${current?.name}?`}
        description="They lose access to this workspace right away; others they are in aren't affected. Their issues and comments stay, and you can restore them later."
        confirmLabel="Remove"
        pending={deactivate.isPending}
        onConfirm={() => target && deactivate.mutate({ id: target.id })}
      />
    </section>
  );
}

function PersonMenu({
  person,
  active,
  suspended,
  self,
  onRole,
  onReset,
  onDeactivate,
  onReactivate,
}: {
  person: Person;
  active: boolean;
  /** By the server owner, everywhere: no password would let them in. */
  suspended: boolean;
  self: boolean;
  onRole: (role: InviteRole) => void;
  onReset: () => void;
  onDeactivate: () => void;
  onReactivate: () => void;
}) {
  // The dialog opens once the menu has closed: its focus return would otherwise dismiss it.
  const deactivating = useRef(false);
  const other: InviteRole = person.role === 'admin' ? 'member' : 'admin';
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${person.name}`}>
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="min-w-48"
        onCloseAutoFocus={(e) => {
          if (!deactivating.current) return;
          e.preventDefault();
          deactivating.current = false;
          onDeactivate();
        }}
      >
        {active ? (
          <>
            <DropdownMenuItem onSelect={() => onRole(other)}>
              Make {other === 'admin' ? 'an admin' : 'a member'}
            </DropdownMenuItem>
            {!suspended && (
              <DropdownMenuItem onSelect={onReset}>Create password reset link</DropdownMenuItem>
            )}
            {!self && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  variant="destructive"
                  onSelect={() => (deactivating.current = true)}
                >
                  Remove from workspace…
                </DropdownMenuItem>
              </>
            )}
          </>
        ) : (
          <DropdownMenuItem onSelect={onReactivate}>Restore</DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function OneTimeLink({ url, text }: { url: string; text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <div role="status" className="mt-3 rounded-lg border border-border bg-panel p-3">
      <p className="mb-2 text-sm">{text} You won't be able to see it again.</p>
      <div className="flex gap-2">
        <Input
          readOnly
          value={url}
          aria-label="One-time link"
          className="font-mono desk:text-xs"
          onFocus={(e) => e.currentTarget.select()}
        />
        <Button variant="outline" onClick={copy}>
          {copied ? <Check /> : <Copy />}
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
    </div>
  );
}

/** Settings → Account: how you sign in, and signing out. Nothing to show when sign-in is off. */
export function AccountSection() {
  const queryClient = useQueryClient();
  const session = useSession();
  const [editing, setEditing] = useState<'email' | 'password' | null>(null);
  const signOut = useMutation({ mutationFn: logout, onSuccess: () => signedOut(queryClient) });

  if (!session?.authEnabled) return null;
  const { email } = session;

  return (
    <section className="mt-10">
      <h1 className={SETTINGS_TITLE}>Account</h1>
      <p className="mt-1 mb-6 text-sm text-muted-foreground">
        {email ? `You sign in as ${email}.` : 'Set the email you want to sign in with.'} Your email
        and password are the same in all your workspaces.
      </p>
      {editing ? (
        <CredentialForm key={editing} what={editing} onDone={() => setEditing(null)} />
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setEditing('email')}>
            {email ? 'Change email' : 'Set email'}
          </Button>
          <Button variant="outline" onClick={() => setEditing('password')}>
            Change password
          </Button>
          <Button variant="outline" onClick={() => signOut.mutate()} disabled={signOut.isPending}>
            {signOut.isPending ? 'Signing out…' : 'Sign out'}
          </Button>
        </div>
      )}
    </section>
  );
}

function CredentialForm({ what, onDone }: { what: 'email' | 'password'; onDone: () => void }) {
  const queryClient = useQueryClient();
  const [current, setCurrent] = useState('');
  const [value, setValue] = useState('');
  const save = useMutation({
    mutationFn: () =>
      what === 'email'
        ? changeEmail({ current, email: value.trim() })
        : changePassword({ current, password: value }),
    meta: { errorToast: false }, // shown under the fields
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: SESSION_KEY });
      toast.success(
        what === 'email' ? 'Email saved' : 'Password changed. Other devices are signed out.',
      );
      onDone();
    },
  });
  const ready =
    !!current && (what === 'email' ? !!value.trim() : value.length >= MIN_PASSWORD_LENGTH);
  return (
    <form
      className="flex max-w-sm flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && !save.isPending) save.mutate();
      }}
    >
      {what === 'email' ? (
        <LabeledInput
          id="account-email"
          label="Email"
          type="email"
          autoComplete="email"
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      ) : (
        <LabeledInput
          id="account-password"
          label="New password"
          hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}
          type="password"
          autoComplete="new-password"
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      )}
      <LabeledInput
        id="account-current"
        label="Current password"
        type="password"
        autoComplete="current-password"
        value={current}
        onChange={(e) => setCurrent(e.target.value)}
      />
      {save.error && (
        <p role="alert" className="text-sm text-destructive">
          {authErrorText(save.error)}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={!ready || save.isPending}>
          Save
        </Button>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
