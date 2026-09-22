import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Monitor, Moon, Sun, type LucideIcon } from 'lucide-react';
import {
  setThemePreference,
  useResolvedTheme,
  useThemePreference,
  type ThemePreference,
} from '../lib/theme';
import { Button } from '@/components/ui/button';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { SESSION_KEY, fetchSession, logout } from '../lib/auth';
import { useTRPC } from '../lib/trpc';

const THEMES: { value: ThemePreference; label: string; hint: string; Icon: LucideIcon }[] = [
  { value: 'light', label: 'Light', hint: 'Always light', Icon: Sun },
  { value: 'dark', label: 'Dark', hint: 'Always dark', Icon: Moon },
  { value: 'system', label: 'System', hint: 'Match your device', Icon: Monitor },
];

export function SettingsPage() {
  return (
    <div className="mx-auto max-w-2xl px-6 py-8">
      <h1 className="mb-8 text-xl font-semibold tracking-tight">Settings</h1>
      <AppearanceSection />
      <IntegrationsSection />
      <AccountSection />
    </div>
  );
}

function AppearanceSection() {
  const preference = useThemePreference();
  const resolved = useResolvedTheme();

  return (
    <section className="mb-10">
      <h2 className="text-sm font-medium">Appearance</h2>
      <p className="mb-3 mt-1 text-sm text-muted-foreground">
        {preference === 'system'
          ? `Following your device — currently ${resolved}.`
          : `Always ${preference}, regardless of your device.`}
      </p>

      <RadioGroup
        value={preference}
        onValueChange={setThemePreference}
        aria-label="Theme"
        className="grid grid-cols-3 gap-3"
      >
        {THEMES.map(({ value, label, hint, Icon }) => (
          // The indicator dot is hidden; the whole card is the clickable target and carries the
          // checked styling instead, via the same peer trick the dot itself uses internally.
          <label key={value} className="cursor-pointer">
            <RadioGroupItem value={value} className="peer sr-only" />
            <div className="flex flex-col items-center gap-1.5 rounded-lg border border-border bg-panel px-3 py-4 text-center transition-colors hover:border-muted-foreground peer-data-[state=checked]:border-primary peer-data-[state=checked]:ring-1 peer-data-[state=checked]:ring-primary peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary">
              <Icon
                size={20}
                className={preference === value ? 'text-primary' : 'text-muted-foreground'}
              />
              <span className="text-sm font-medium">{label}</span>
              <span className="text-xs text-muted-foreground">{hint}</span>
            </div>
          </label>
        ))}
      </RadioGroup>
    </section>
  );
}

function AccountSection() {
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: SESSION_KEY, queryFn: fetchSession, staleTime: Infinity });
  const signOut = useMutation({
    mutationFn: logout,
    onSuccess: () => {
      // Drop the cached tasks so none linger for the next sign-in — but not the session query
      // itself (clear() would): AuthGate is watching it, and would never hear it change.
      queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== SESSION_KEY[0] });
      queryClient.setQueryData(SESSION_KEY, { authEnabled: true, authenticated: false });
    },
  });

  // No sign-in configured (local development): nothing to show.
  if (!data?.authEnabled) return null;

  return (
    <section className="mt-10">
      <h2 className="text-sm font-medium">Account</h2>
      <p className="mb-3 mt-1 text-sm text-muted-foreground">You're signed in on this device.</p>
      <Button variant="outline" onClick={() => signOut.mutate()} disabled={signOut.isPending}>
        {signOut.isPending ? 'Signing out…' : 'Sign out'}
      </Button>
    </section>
  );
}

const DOT = {
  active: 'bg-completed',
  disabled: 'bg-muted-foreground',
  error: 'bg-destructive',
} as const;

const STATE_LABEL = { active: 'Active', disabled: 'Not configured', error: 'Error' } as const;

function IntegrationsSection() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { data: connectors, error } = useQuery(trpc.connector.list.queryOptions());
  const sync = useMutation(
    trpc.connector.sync.mutationOptions({
      onSettled: () => queryClient.invalidateQueries(trpc.connector.pathFilter()),
    }),
  );

  return (
    <section>
      <h2 className="text-sm font-medium">Integrations</h2>
      <p className="mb-3 mt-1 text-sm text-muted-foreground">
        Configured with environment variables (a <code className="font-mono text-xs">.env</code>{' '}
        file locally, your host's settings when deployed); restart the API after changing them.
      </p>

      {error && (
        <p className="text-sm text-destructive">Couldn't load integrations: {error.message}</p>
      )}

      <ul className="divide-y divide-border rounded-lg border border-border bg-panel">
        {connectors?.map((c) => (
          <li key={c.id} className="flex items-start gap-3 p-4">
            <span
              className={`mt-1.5 size-2 shrink-0 rounded-full ${DOT[c.status.state]}`}
              aria-hidden
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-2">
                <span className="text-sm font-medium">{c.name}</span>
                <span className="text-xs text-muted-foreground">{STATE_LABEL[c.status.state]}</span>
              </div>
              {c.description && (
                <p className="mt-0.5 text-sm text-muted-foreground">{c.description}</p>
              )}
              {c.status.detail && (
                <p className="mt-1 break-words font-mono text-xs text-muted-foreground">
                  {c.status.detail}
                </p>
              )}
              {sync.error && sync.variables?.id === c.id && (
                <p className="mt-1 text-xs text-destructive">{sync.error.message}</p>
              )}
            </div>
            {c.canSync && c.status.state === 'active' && (
              <Button
                variant="outline"
                onClick={() => sync.mutate({ id: c.id })}
                disabled={sync.isPending && sync.variables?.id === c.id}
              >
                {sync.isPending && sync.variables?.id === c.id ? 'Syncing…' : 'Sync now'}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
