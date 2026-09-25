import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  Circle,
  CircleX,
  Copy,
  Monitor,
  Moon,
  Sun,
  Tv,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';
import {
  PHOSPHORS,
  setCrtAccent,
  setPhosphor,
  setThemePreference,
  useCrt,
  useResolvedTheme,
  useThemePreference,
  type Phosphor,
  type ThemePreference,
} from '../lib/theme';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { SESSION_KEY, fetchSession, logout } from '../lib/auth';
import { useTRPC } from '../lib/trpc';

const THEMES: { value: ThemePreference; label: string; hint: string; Icon: LucideIcon }[] = [
  { value: 'light', label: 'Light', hint: 'Always light', Icon: Sun },
  { value: 'dark', label: 'Dark', hint: 'Always dark', Icon: Moon },
  { value: 'system', label: 'System', hint: 'Match your device', Icon: Monitor },
  { value: 'crt', label: 'Retro', hint: 'Old-monitor phosphor', Icon: Tv },
];

// Both options are strictly one hue; they differ only in how a problem (an error, an overdue date,
// an urgent issue) is flagged.
const CRT_ACCENTS = [
  { value: 'accent', label: 'One accent color', hint: 'Problems stand out in red' },
  { value: 'mono', label: 'Monochrome', hint: 'Problems are reverse video' },
] as const;

export function SettingsPage() {
  return (
    <div className="mx-auto max-w-2xl px-6 py-8">
      <h1 className="mb-8 text-xl font-semibold tracking-tight">Settings</h1>
      <AppearanceSection />
      <IntegrationsSection />
      <CalendarSection />
      <AccountSection />
    </div>
  );
}

const CARD =
  'rounded-lg border border-border bg-panel text-center transition-colors hover:border-muted-foreground peer-data-[state=checked]:border-primary peer-data-[state=checked]:ring-1 peer-data-[state=checked]:ring-primary peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary';

function AppearanceSection() {
  const preference = useThemePreference();
  const resolved = useResolvedTheme();
  const crt = useCrt();

  return (
    <section className="mb-10">
      <h2 className="text-sm font-medium">Appearance</h2>
      <p className="mb-3 mt-1 text-sm text-muted-foreground">
        {preference === 'system'
          ? `Following your device — currently ${resolved}.`
          : preference === 'crt'
            ? 'One phosphor color on black, like an old terminal.'
            : `Always ${preference}, regardless of your device.`}
      </p>

      <RadioGroup
        value={preference}
        onValueChange={(value) => setThemePreference(value as ThemePreference)}
        aria-label="Theme"
        className="grid grid-cols-2 gap-3 sm:grid-cols-4"
      >
        {THEMES.map(({ value, label, hint, Icon }) => (
          // The indicator dot is hidden; the whole card is the clickable target and carries the
          // checked styling instead, via the same peer trick the dot itself uses internally.
          <label key={value} className="cursor-pointer">
            <RadioGroupItem value={value} className="peer sr-only" />
            <div className={`${CARD} flex flex-col items-center gap-1.5 px-3 py-4`}>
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

      {preference === 'crt' && (
        <>
          <h3 className="mb-2 mt-5 text-sm font-medium">Phosphor</h3>
          <RadioGroup
            value={crt.phosphor}
            onValueChange={(value) => setPhosphor(value as Phosphor)}
            aria-label="Phosphor color"
            className="grid grid-cols-2 gap-3 sm:grid-cols-4"
          >
            {PHOSPHORS.map(({ value, label }) => (
              <label key={value} className="cursor-pointer">
                <RadioGroupItem value={value} className="peer sr-only" />
                {/* Each card paints itself in its own phosphor: `data-phosphor` scopes the palette
                    variables from index.css to it. */}
                <div
                  data-phosphor={value}
                  className="flex items-center gap-2 rounded-lg border border-border bg-(--crt-bg) px-3 py-2.5 text-(--crt-fg) transition-colors hover:border-(color:--crt-fg) peer-data-[state=checked]:border-(color:--crt-fg) peer-data-[state=checked]:ring-1 peer-data-[state=checked]:ring-(color:--crt-fg) peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary"
                >
                  <span className="size-3 shrink-0 rounded-full bg-(--crt-fg)" aria-hidden />
                  <span className="text-sm">{label}</span>
                </div>
              </label>
            ))}
          </RadioGroup>

          <h3 className="mb-2 mt-5 text-sm font-medium">Problems</h3>
          <RadioGroup
            value={crt.accent ? 'accent' : 'mono'}
            onValueChange={(value) => setCrtAccent(value === 'accent')}
            aria-label="Accent color"
            className="grid grid-cols-2 gap-3"
          >
            {CRT_ACCENTS.map(({ value, label, hint }) => (
              <label key={value} className="cursor-pointer">
                <RadioGroupItem value={value} className="peer sr-only" />
                <div className={`${CARD} flex flex-col items-center gap-1 px-3 py-3`}>
                  <span className="text-sm font-medium">{label}</span>
                  <span className="text-xs text-muted-foreground">{hint}</span>
                </div>
              </label>
            ))}
          </RadioGroup>
        </>
      )}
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

// Each state has its own shape as well as its own color, so it reads in the one-color themes too.
const STATE_MARK = {
  active: <Circle className="size-3.5 fill-completed text-completed" />,
  disabled: <Circle className="size-3.5 text-muted-foreground" />,
  error: <CircleX className="size-3.5 text-destructive" />,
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
            <span className="mt-0.5 shrink-0" aria-hidden>
              {STATE_MARK[c.status.state]}
            </span>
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

function CalendarSection() {
  const trpc = useTRPC();
  const { data, error } = useQuery(trpc.calendar.feed.queryOptions());
  const [copied, setCopied] = useState(false);

  // The server knows the path and token; this page knows the origin the owner reached it on.
  const url = data?.path ? new URL(data.path, window.location.origin) : null;
  const webcal = url ? url.href.replace(/^https?:/, 'webcal:') : null;
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);

  const copy = async () => {
    if (!url) return;
    await navigator.clipboard.writeText(url.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <section className="mt-10">
      <h2 className="text-sm font-medium">Calendar</h2>
      <p className="mb-3 mt-1 text-sm text-muted-foreground">
        Subscribe to this feed and open issues with a due date show up as all-day events in your
        calendar. Completing or canceling an issue removes its event. Calendar apps check for
        changes on their own schedule, from every few minutes (Apple) to every few hours (Google).
      </p>

      {error && <p className="text-sm text-destructive">Couldn't load the feed: {error.message}</p>}

      {url && webcal && (
        <>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              readOnly
              value={url.href}
              aria-label="Calendar feed URL"
              className="font-mono md:text-xs"
              onFocus={(e) => e.currentTarget.select()}
            />
            <div className="flex gap-2">
              <Button variant="outline" onClick={copy}>
                {copied ? <Check /> : <Copy />}
                {copied ? 'Copied' : 'Copy'}
              </Button>
              <Button asChild>
                <a href={webcal}>Subscribe</a>
              </Button>
            </div>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            {local
              ? 'This is a localhost address, which only this computer can reach. Open Settings from the address your phone uses (e.g. your Tailscale name) to get a URL it can subscribe to.'
              : 'The URL contains a secret: anyone with it can read your due tasks. To revoke it, set CALENDAR_TOKEN to a new value.'}
          </p>
        </>
      )}
    </section>
  );
}
