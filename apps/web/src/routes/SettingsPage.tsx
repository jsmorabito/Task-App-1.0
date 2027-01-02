import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  Circle,
  CircleX,
  Copy,
  Monitor,
  Moon,
  Repeat,
  SlidersHorizontal,
  Sun,
  Trash2,
  type LucideIcon,
} from 'lucide-react';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Link, Navigate, useParams } from 'react-router';
import {
  PHOSPHORS,
  setAppearance,
  setCrtAccent,
  setPhosphor,
  setSky,
  setThemeName,
  useAppearance,
  useCrt,
  useResolvedTheme,
  useSky,
  useSkyTime,
  useThemeName,
  type Appearance,
  type Phosphor,
  type SkyMode,
  type ThemeName,
} from '../lib/theme';
import { NAV_SPRITES, type NavIconName } from '../lib/pixelArt';
import { PixelSprite, usePixelArt } from '../components/PixelSprite';
import { AssigneeIcon } from '../components/AssigneeIcon';
import { CustomizeSidebarDialog } from '../components/SidebarPages';
import { SkyThumbnail } from '../components/SidebarSky';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Switch } from '@/components/ui/switch';
import { AccountSection, PeopleSection } from '../components/PeopleSettings';
import { PhoneHeader } from '../components/PhoneHeader';
import { SettingsIndex } from '../components/SettingsSidebar';
import { WorkspaceTriageSection } from '../components/TriageSettings';
import { ServerSection } from '../components/ServerSettings';
import { WorkspaceIcon } from '../components/WorkspaceIcon';
import { toAvatar, type Fit } from '../lib/avatar';
import { SESSION_KEY, useRole, useSession, useWorkspaces } from '../lib/auth';
import { isFirstWorkspace, openWorkspace, workspaceSlug } from '../lib/workspace';
import { baseOf } from '../lib/workspacePath';
import { OLD_SETTINGS, SETTINGS_TITLE } from '../lib/settingsPages';
import { toast } from '../lib/toast';
import { useTRPC } from '../lib/trpc';
import { useSettingsGroups } from '../lib/useSettingsGroups';
import { useIsPhone } from '../lib/useViewport';

const APPEARANCES: {
  value: Appearance;
  label: string;
  hint: string;
  Icon: LucideIcon;
  pixel: NavIconName;
}[] = [
  { value: 'light', label: 'Light', hint: 'Always light', Icon: Sun, pixel: 'sun' },
  { value: 'dark', label: 'Dark', hint: 'Always dark', Icon: Moon, pixel: 'moon' },
  { value: 'system', label: 'System', hint: 'Match your device', Icon: Monitor, pixel: 'monitor' },
];

const THEMES: { value: ThemeName; label: string; hint: string }[] = [
  { value: 'default', label: 'Default', hint: 'Clean and quiet' },
  { value: 'cartoon', label: 'Cartoon', hint: 'Pixel art, hand-lettered' },
  { value: 'console', label: 'Console', hint: 'Old-monitor phosphor' },
];

const SKY_MODES: { value: SkyMode; label: string }[] = [
  { value: 'clock', label: 'Follow the clock' },
  { value: 'day', label: 'Always day' },
  { value: 'night', label: 'Always night' },
];

// Both options are strictly one hue; they differ only in how a problem (an error, an overdue date,
// an urgent issue) is flagged.
const CRT_ACCENTS = [
  { value: 'accent', label: 'One accent color', hint: 'Problems stand out in red' },
  { value: 'mono', label: 'Monochrome', hint: 'Problems are reverse video' },
] as const;

/** What each page of Settings holds (`lib/settingsPages.ts` names and groups them). */
const CONTENT: Record<string, () => ReactNode> = {
  profile: () => <ProfileSection />,
  account: () => <AccountSection />,
  appearance: () => (
    <>
      <h1 className={SETTINGS_TITLE}>Appearance</h1>
      <AppearanceSection />
      <ThemeSection />
      <SidebarSettings />
    </>
  ),
  general: () => <GeneralPage />,
  people: () => <PeopleSection />,
  recurring: () => <RecurringSection />,
  triage: () => <WorkspaceTriageSection />,
  claude: () => <ClaudeSection />,
  agents: () => <AgentsSection />,
  calendar: () => <CalendarSection />,
  integrations: () => <IntegrationsPage />,
  server: () => <ServerSection />,
};

/**
 * One page of Settings. The app's sidebar lists the pages (`SettingsSidebar`) while the tab is on one; a
 * phone gets that list at `/settings`. `/settings/labels` is a page component of its own.
 */
export function SettingsPage() {
  const { section } = useParams();
  const phone = useIsPhone();
  const groups = useSettingsGroups();
  const top = useRef<HTMLDivElement>(null);
  // The next page starts at its top, not where the last one was scrolled to.
  useLayoutEffect(() => {
    top.current?.closest('[data-scroll-container]')?.scrollTo(0, 0);
  }, [section]);

  if (!section) return phone ? <SettingsIndex /> : <Navigate to="/settings/profile" replace />;
  const old = OLD_SETTINGS[section];
  if (old) return <Navigate to={`/settings/${old}`} replace />;
  const page = groups.flatMap((g) => g.pages).find((p) => p.id === section);
  const content = page && CONTENT[page.id];
  if (!content) return <Navigate to="/settings" replace />;
  return (
    <div ref={top}>
      {phone && <PhoneHeader fallback="/settings" />}
      {/* The sections' own margins are for when they stood in one long page. */}
      <div className="mx-auto flex max-w-2xl flex-col gap-10 px-4 pt-4 pb-12 desk:px-6 desk:pt-12 [&>section]:my-0">
        {content()}
      </div>
    </div>
  );
}

function GeneralPage() {
  const { isAdmin } = useRole();
  const { current } = useWorkspaces();
  return (
    <>
      <div>
        <h1 className={SETTINGS_TITLE}>General</h1>
        {!isAdmin && (
          <p className="mt-1 text-sm text-muted-foreground">
            {current?.name}'s owner and admins invite people and rename the workspace.
          </p>
        )}
      </div>
      {isAdmin && <WorkspaceSection />}
      <TrashSection />
      <DeleteWorkspaceSection />
    </>
  );
}

/** For the server owner: they are set up with the server's environment variables. */
function IntegrationsPage() {
  return (
    <>
      <IntegrationsSection />
      {/* Shows the API token, which acts for the server owner. The plugin's own requests name no
          workspace, so it reaches the first one only. */}
      {isFirstWorkspace && <ObsidianPluginSection />}
    </>
  );
}

/** The way to "Customize sidebar" for who doesn't find it under More. */
function SidebarSettings() {
  const [open, setOpen] = useState(false);
  return (
    <section>
      <h2 className="text-sm font-medium">Sidebar</h2>
      <p className="mb-3 mt-1 text-sm text-muted-foreground">
        Choose which pages you see and in what order. There are more than the ones you start with,
        like Checklist and Initiatives.
      </p>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <SlidersHorizontal /> Customize sidebar
      </Button>
      {open && <CustomizeSidebarDialog onClose={() => setOpen(false)} />}
    </section>
  );
}

const CARD =
  'rounded-lg border border-border bg-panel text-center transition-colors hover:border-muted-foreground peer-data-[state=checked]:border-primary peer-data-[state=checked]:ring-1 peer-data-[state=checked]:ring-primary peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary peer-disabled:cursor-not-allowed peer-disabled:opacity-50';

function AppearanceSection() {
  const appearance = useAppearance();
  const resolved = useResolvedTheme();
  const theme = useThemeName();
  const pixel = usePixelArt();
  const locked = theme === 'console';

  return (
    <section className="mb-10">
      <h2 className="text-sm font-medium">Light or dark</h2>
      <p className="mt-1 mb-3 text-sm text-muted-foreground">
        {locked
          ? 'The Console theme is always dark.'
          : appearance === 'system'
            ? `Following your device — currently ${resolved}.`
            : `Always ${appearance}, regardless of your device.`}
      </p>

      <RadioGroup
        value={appearance}
        onValueChange={(value) => setAppearance(value as Appearance)}
        disabled={locked}
        aria-label="Appearance"
        className="grid grid-cols-3 gap-3"
      >
        {APPEARANCES.map(({ value, label, hint, Icon, pixel: sprite }) => (
          // The indicator dot is hidden; the whole card is the clickable target and carries the
          // checked styling instead, via the same peer trick the dot itself uses internally.
          <label key={value} className="cursor-pointer">
            <RadioGroupItem value={value} className="peer sr-only" />
            <div
              className={`${CARD} flex flex-col items-center gap-1.5 px-3 py-4 ${
                appearance === value ? 'text-primary' : 'text-muted-foreground'
              }`}
            >
              {pixel ? <PixelSprite sprite={NAV_SPRITES[sprite]} scale={3} /> : <Icon size={20} />}
              <span className="text-sm font-medium text-foreground">{label}</span>
              <span className="text-xs text-muted-foreground">{hint}</span>
            </div>
          </label>
        ))}
      </RadioGroup>
    </section>
  );
}

function ThemeSection() {
  const theme = useThemeName();
  const resolved = useResolvedTheme();
  const crt = useCrt();
  const sky = useSky();
  const skyTime = useSkyTime();

  return (
    <section className="mb-10">
      <h2 className="text-sm font-medium">Theme</h2>
      <p className="mt-1 mb-3 text-sm text-muted-foreground">
        Colors and style. Default and Cartoon come in light and dark.
      </p>

      <RadioGroup
        value={theme}
        onValueChange={(value) => setThemeName(value as ThemeName)}
        aria-label="Theme"
        className="grid grid-cols-1 gap-3 sm:grid-cols-3"
      >
        {THEMES.map(({ value, label, hint }) => (
          <label key={value} className="cursor-pointer">
            <RadioGroupItem value={value} className="peer sr-only" />
            <div className={`${CARD} flex flex-col items-center gap-1.5 p-2 pb-3`}>
              <div className="h-12 w-full overflow-hidden rounded-md border border-border">
                {value === 'default' && <div className="theme-thumb-default size-full" />}
                {value === 'cartoon' && <SkyThumbnail mode={resolved} time={skyTime} />}
                {value === 'console' && (
                  <div
                    data-phosphor={crt.phosphor}
                    className="flex size-full items-center justify-center bg-(--crt-bg) font-mono text-sm text-(--crt-fg)"
                  >
                    &gt; ready_
                  </div>
                )}
              </div>
              <span className="text-sm font-medium">{label}</span>
              <span className="text-xs text-muted-foreground">{hint}</span>
            </div>
          </label>
        ))}
      </RadioGroup>

      {theme === 'cartoon' && (
        <>
          <h3 className="mt-5 mb-1 text-sm font-medium">Sky</h3>
          <p className="mb-2 text-sm text-muted-foreground">
            The sidebar's sky, and the empty inbox's window.
          </p>
          <RadioGroup
            value={sky.mode}
            onValueChange={(value) => setSky({ mode: value as SkyMode })}
            aria-label="Sky"
            className="grid grid-cols-3 gap-3"
          >
            {SKY_MODES.map(({ value, label }) => (
              <label key={value} className="cursor-pointer">
                <RadioGroupItem value={value} className="peer sr-only" />
                <div className={`${CARD} px-3 py-2.5 text-sm`}>{label}</div>
              </label>
            ))}
          </RadioGroup>
          {sky.mode === 'clock' && (
            <div className="mt-3 flex flex-wrap gap-4">
              <label className="flex items-center gap-2 text-sm">
                Day starts
                <Input
                  type="time"
                  value={sky.dayStart}
                  onChange={(e) => setSky({ dayStart: e.target.value })}
                  className="w-28"
                />
              </label>
              <label className="flex items-center gap-2 text-sm">
                Night starts
                <Input
                  type="time"
                  value={sky.nightStart}
                  onChange={(e) => setSky({ nightStart: e.target.value })}
                  className="w-28"
                />
              </label>
              <span className="self-center text-sm text-muted-foreground">It's {skyTime} now.</span>
            </div>
          )}
        </>
      )}

      {theme === 'console' && (
        <>
          <h3 className="mt-5 mb-2 text-sm font-medium">Phosphor</h3>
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

          <h3 className="mt-5 mb-2 text-sm font-medium">Problems</h3>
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
      meta: { errorToast: false }, // shown under the integration
      onSettled: () => queryClient.invalidateQueries(trpc.connector.pathFilter()),
    }),
  );

  return (
    <section>
      <h1 className={SETTINGS_TITLE}>Integrations</h1>
      <p className="mt-1 mb-6 text-sm text-muted-foreground">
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

const shortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });

/** The MCP endpoint as a claude.ai / Claude app custom connector (OAuth, `routes/oauth.ts`). */
function ClaudeSection() {
  const { isServerOwner } = useRole();
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { data } = useQuery(trpc.oauth.connections.queryOptions());
  const disconnect = useMutation(
    trpc.oauth.disconnect.mutationOptions({
      meta: { errorToast: "Couldn't disconnect" },
      onSettled: () => queryClient.invalidateQueries(trpc.oauth.connections.pathFilter()),
    }),
  );
  const [copied, setCopied] = useState(false);
  const { current } = useWorkspaces();
  const name = current?.name ?? 'this workspace';
  // This workspace's own address, so another one can be a second connector.
  const url = `${window.location.origin}/mcp/${workspaceSlug}`;
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);

  const copy = async () => {
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  if (!data) return null;

  return (
    <section className="mt-10">
      <h1 className={SETTINGS_TITLE}>Claude</h1>
      {!data.enabled ? (
        <p className="mt-1 text-sm text-muted-foreground">
          {isServerOwner ? (
            <>
              Set <code className="font-mono text-xs">API_TOKEN</code> to turn on the remote MCP
              endpoint, so Claude can be connected to your tasks.
            </>
          ) : (
            "Connecting Claude isn't turned on here. Ask whoever runs this server."
          )}
        </p>
      ) : (
        <>
          <p className="mb-3 mt-1 text-sm text-muted-foreground">
            In Claude, go to Settings → Connectors → Add custom connector and paste this URL. You'll
            be sent here to approve it. Then Claude can read and change the tasks of {name} for you,
            in the web, desktop and mobile apps. Each workspace has its own URL.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              readOnly
              value={url}
              aria-label="Connector URL"
              className="font-mono desk:text-xs"
              onFocus={(e) => e.currentTarget.select()}
            />
            <Button variant="outline" onClick={copy}>
              {copied ? <Check /> : <Copy />}
              {copied ? 'Copied' : 'Copy'}
            </Button>
          </div>
          {local && (
            <p className="mt-2 text-xs text-muted-foreground">
              This is a localhost address, which claude.ai can't reach. Use your deployed URL.
            </p>
          )}

          {data.connections.length > 0 && (
            <ul className="mt-4 divide-y divide-border rounded-lg border border-border bg-panel">
              {data.connections.map((c) => (
                <li key={c.clientId} className="flex items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{c.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {name} · connected {shortDate.format(c.connectedAt)}
                      {c.lastUsedAt && ` · last used ${shortDate.format(c.lastUsedAt)}`}
                    </div>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => disconnect.mutate({ clientId: c.clientId })}
                    disabled={disconnect.isPending && disconnect.variables?.clientId === c.clientId}
                  >
                    Disconnect
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

/** Connects the Canvas Plus Obsidian plugin: one click (an obsidian:// link the plugin confirms), or copy the values. */
function ObsidianPluginSection() {
  const trpc = useTRPC();
  const { data, error } = useQuery(trpc.apiAccess.get.queryOptions());
  const [copied, setCopied] = useState<'url' | 'token' | null>(null);
  const url = window.location.origin;

  const copy = async (what: 'url' | 'token', text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(what);
    setTimeout(() => setCopied(null), 1500);
  };

  if (!data) {
    return error ? (
      <section className="mt-10">
        <h2 className="text-sm font-medium">Obsidian canvas plugin</h2>
        <p className="mt-1 text-sm text-destructive">Couldn't load: {error.message}</p>
      </section>
    ) : null;
  }

  const link = `obsidian://canvas-plus-taskapp?${new URLSearchParams({
    url,
    ...(data.token ? { token: data.token } : {}),
  })}`;

  return (
    <section className="mt-10">
      <h2 className="text-sm font-medium">Obsidian canvas plugin</h2>
      <p className="mb-3 mt-1 text-sm text-muted-foreground">
        Show these tasks on Obsidian canvases with the Canvas Plus plugin (separate from the note
        sync above). Connect opens Obsidian, which asks you to confirm before it saves this address
        {data.token ? ' and the API token' : ''}.
      </p>
      <Button asChild>
        <a href={link}>Connect Obsidian</a>
      </Button>

      <p className="mb-2 mt-4 text-xs text-muted-foreground">
        Or enter them in the plugin's settings:
      </p>
      <div className="flex flex-col gap-2">
        <div className="flex gap-2">
          <Input
            readOnly
            value={url}
            aria-label="Server address"
            className="font-mono desk:text-xs"
            onFocus={(e) => e.currentTarget.select()}
          />
          <Button variant="outline" onClick={() => copy('url', url)}>
            {copied === 'url' ? <Check /> : <Copy />}
            {copied === 'url' ? 'Copied' : 'Copy'}
          </Button>
        </div>
        {data.token ? (
          <div className="flex gap-2">
            <Input
              readOnly
              type="password"
              value={data.token}
              aria-label="API token"
              className="font-mono desk:text-xs"
            />
            <Button variant="outline" onClick={() => copy('token', data.token!)}>
              {copied === 'token' ? <Check /> : <Copy />}
              {copied === 'token' ? 'Copied' : 'Copy'}
            </Button>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            No <code className="font-mono">API_TOKEN</code> is set, so no token is needed here. Set
            one before exposing the server beyond this computer.
          </p>
        )}
      </div>
    </section>
  );
}

function RecurringSection() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { data: templates, error } = useQuery(trpc.recurringIssue.list.queryOptions());
  const invalidate = () => queryClient.invalidateQueries(trpc.recurringIssue.pathFilter());
  const toggle = useMutation(
    trpc.recurringIssue.update.mutationOptions({
      // Resuming a due template spawns its first issue synchronously (see recurring-issues.ts),
      // so any issue list elsewhere in the app should pick it up too.
      onSuccess: async () => {
        await Promise.all([invalidate(), queryClient.invalidateQueries(trpc.issue.pathFilter())]);
      },
    }),
  );
  const remove = useMutation(trpc.recurringIssue.delete.mutationOptions({ onSuccess: invalidate }));

  return (
    <section className="mt-10">
      <h1 className={SETTINGS_TITLE}>Recurring</h1>
      <p className="mt-1 mb-6 text-sm text-muted-foreground">
        Templates that automatically create a new issue on a schedule.
      </p>

      {error && (
        <p className="text-sm text-destructive">Couldn't load recurring issues: {error.message}</p>
      )}

      {templates && templates.length === 0 && (
        <p className="text-sm text-muted-foreground">
          None yet — turn on "Make recurring" when creating an issue.
        </p>
      )}

      {templates && templates.length > 0 && (
        <ul className="divide-y divide-border rounded-lg border border-border bg-panel">
          {templates.map((t) => (
            <li key={t.id} className="flex items-center gap-3 p-4">
              <Repeat className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-2">
                  <span className="truncate text-sm font-medium">{t.title}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{t.team.key}</span>
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Every {t.intervalCount} {t.intervalUnit}
                  {t.intervalCount === 1 ? '' : 's'} · Next {t.nextRunAt}
                </p>
              </div>
              <Switch
                checked={t.active}
                onCheckedChange={(active) => toggle.mutate({ id: t.id, patch: { active } })}
                aria-label={t.active ? 'Pause' : 'Resume'}
              />
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Delete"
                onClick={() => remove.mutate({ id: t.id })}
                disabled={remove.isPending && remove.variables?.id === t.id}
              >
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The workspace's name, for its owner and admins. Its address is fixed: links contain it. */
function WorkspaceSection() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { current } = useWorkspaces();
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? current?.name ?? '';
  const save = useMutation(
    trpc.workspace.rename.mutationOptions({
      meta: { errorToast: "Couldn't rename the workspace" },
      onSuccess: async () => {
        await queryClient.invalidateQueries({ queryKey: SESSION_KEY });
        await queryClient.invalidateQueries({ queryKey: trpc.server.pathKey() });
        setDraft(null);
      },
    }),
  );
  const picture = useMutation(
    trpc.workspace.setImage.mutationOptions({
      meta: { errorToast: "Couldn't save the picture" },
      onSuccess: () => queryClient.invalidateQueries({ queryKey: SESSION_KEY }),
    }),
  );
  const dirty = !!current && value.trim() !== '' && value.trim() !== current.name;
  if (!current) return null;
  return (
    <section className="mt-10">
      <h2 className="text-sm font-medium">Name</h2>
      <p className="mb-3 mt-1 text-sm text-muted-foreground">
        Its address is{' '}
        <span className="font-mono text-xs">
          {window.location.host}
          {baseOf(current.slug)}
        </span>
        , which can't be changed.
      </p>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (dirty && !save.isPending) save.mutate({ name: value });
        }}
      >
        <Input
          value={value}
          onChange={(e) => setDraft(e.target.value)}
          aria-label="Workspace name"
          maxLength={60}
          className="max-w-64"
        />
        <Button type="submit" variant="outline" disabled={!dirty || save.isPending}>
          Save
        </Button>
      </form>
      <h2 className="mt-6 text-sm font-medium">Picture</h2>
      <p className="mt-1 mb-3 text-sm text-muted-foreground">
        A logo or photo, shown in the sidebar to everyone in the workspace.
      </p>
      <div className="flex items-center gap-2">
        <WorkspaceIcon name={current.name} image={current.image} className="size-10 text-lg" />
        <PicturePicker
          image={current.image}
          fit="contain"
          pending={picture.isPending}
          onChange={(image) => picture.mutate({ image })}
        />
      </div>
    </section>
  );
}

/** For the workspace's owner. The first workspace stays: the server's own settings point at it. */
function DeleteWorkspaceSection() {
  const trpc = useTRPC();
  const { all, current } = useWorkspaces();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const remove = useMutation(
    trpc.workspace.delete.mutationOptions({
      meta: { errorToast: false }, // shown in the dialog
      onSuccess: () => {
        const next = all.find((w) => w.slug !== current?.slug);
        if (next) openWorkspace(next.slug, { replace: true });
      },
    }),
  );
  if (!current || current.role !== 'owner' || isFirstWorkspace) return null;
  const only = all.length < 2;
  const matches = typed.trim() === current.name;
  // Until the next workspace has loaded, too.
  const busy = remove.isPending || remove.isSuccess;
  return (
    <section>
      <h2 className="text-sm font-medium">Delete workspace</h2>
      <p className="mb-3 mt-1 text-sm text-muted-foreground">
        {only
          ? 'This is your only workspace. Create another one before you delete it.'
          : 'Deletes everything in it for everyone, for good. This can’t be undone.'}
      </p>
      <Button
        variant="destructive"
        disabled={only}
        onClick={() => {
          setTyped('');
          remove.reset();
          setOpen(true);
        }}
      >
        Delete {current.name}…
      </Button>
      <Dialog open={open} onOpenChange={(next) => !busy && setOpen(next)}>
        <DialogContent showCloseButton={false} className="gap-3 sm:max-w-md">
          <DialogTitle className="text-sm leading-normal font-semibold">
            Delete {current.name}?
          </DialogTitle>
          <DialogDescription className="leading-relaxed">
            All its issues, projects, comments and images are deleted for everyone, right away and
            for good. People keep their accounts and their other workspaces.
          </DialogDescription>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (matches && !busy) remove.mutate({ name: typed });
            }}
          >
            <label className="flex flex-col gap-1.5 text-sm">
              <span>
                Type <span className="font-medium">{current.name}</span> to confirm
              </span>
              <Input
                autoFocus
                autoComplete="off"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
              />
            </label>
            {remove.error && (
              <p role="alert" className="mt-2 text-sm text-destructive">
                {remove.error.message}
              </p>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <DialogClose asChild>
                <Button type="button" variant="outline" disabled={busy}>
                  Cancel
                </Button>
              </DialogClose>
              <Button type="submit" variant="destructive-solid" disabled={!matches || busy}>
                Delete workspace
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}

function ProfileSection() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const me = useSession()?.user;
  const { all, current } = useWorkspaces();
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? me?.name ?? '';
  const mine = useQuery(trpc.assignee.list.queryOptions()).data?.find((a) => a.isMe);
  const picture = useMutation(
    trpc.assignee.setMyImage.mutationOptions({
      meta: { errorToast: "Couldn't save the picture" },
      onSuccess: () => queryClient.invalidateQueries({ queryKey: trpc.assignee.pathKey() }),
    }),
  );
  const save = useMutation(
    trpc.assignee.setMyName.mutationOptions({
      meta: { errorToast: "Couldn't save your name" },
      onSuccess: () => {
        setDraft(null);
        queryClient.invalidateQueries({ queryKey: SESSION_KEY });
        queryClient.invalidateQueries({ queryKey: trpc.user.pathKey() });
        // Assignee's name is embedded in issues and the picker's list.
        queryClient.invalidateQueries({ queryKey: trpc.assignee.pathKey() });
        queryClient.invalidateQueries({ queryKey: trpc.issue.pathKey() });
      },
    }),
  );
  const dirty = !!me && value.trim() !== '' && value.trim() !== me.name;
  return (
    <section className="mt-10">
      <h1 className={SETTINGS_TITLE}>Profile</h1>
      <p className="mt-1 mb-6 text-sm text-muted-foreground">
        Your name and picture in {current?.name}, as others see them on issues and in the activity.
        {all.length > 1 && ' Your other workspaces keep their own.'}
      </p>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (dirty && !save.isPending) save.mutate({ name: value });
        }}
      >
        <Input
          value={value}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Your name"
          aria-label="Your name"
          maxLength={60}
          disabled={!me}
          className="max-w-64"
        />
        <Button type="submit" variant="outline" disabled={!dirty || save.isPending}>
          Save
        </Button>
      </form>
      {mine && (
        <div className="mt-2 flex items-center gap-2">
          <PicturePicker
            image={mine.image}
            pending={picture.isPending}
            onChange={(image) => picture.mutate({ image })}
          >
            <AssigneeIcon kind={mine.kind} id={mine.id} size={18} />
          </PicturePicker>
        </div>
      )}
    </section>
  );
}

/** An agent's picture (or the bot): click to choose one, with a small × to clear it. */
function AgentImage({ agent }: { agent: PictureOf }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const save = useMutation(
    trpc.assignee.setAgentImage.mutationOptions({
      meta: { errorToast: "Couldn't save the picture" },
      onSuccess: () => queryClient.invalidateQueries({ queryKey: trpc.assignee.pathKey() }),
    }),
  );
  return (
    <PicturePicker
      image={agent.image}
      pending={save.isPending}
      onChange={(image) => save.mutate({ id: agent.id, image })}
    >
      <AssigneeIcon kind={agent.kind} id={agent.id} size={18} />
    </PicturePicker>
  );
}

type PictureOf = { id: string; kind: 'person' | 'agent'; image: string | null };

/**
 * A button that picks a new picture, and "Remove picture" once there is one. `children`: the picture
 * itself as the button; without it, the button says what it does.
 */
function PicturePicker({
  image,
  fit = 'cover',
  children,
  pending,
  onChange,
}: {
  image: string | null;
  fit?: Fit;
  children?: ReactNode;
  pending: boolean;
  onChange: (image: string | null) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    try {
      onChange(await toAvatar(file, fit));
    } catch {
      toast("That file isn't an image the browser can read");
    }
  };
  return (
    <>
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          pick(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      {children ? (
        <Button
          variant="ghost"
          size="icon-sm"
          title="Change picture"
          aria-label="Change picture"
          onClick={() => input.current?.click()}
        >
          {children}
        </Button>
      ) : (
        <Button variant="outline" disabled={pending} onClick={() => input.current?.click()}>
          {image ? 'Change picture' : 'Choose picture'}
        </Button>
      )}
      {image && (
        <Button variant="ghost" size="xs" disabled={pending} onClick={() => onChange(null)}>
          Remove picture
        </Button>
      )}
    </>
  );
}

function AgentsSection() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const { data: assignees } = useQuery(trpc.assignee.list.queryOptions());
  const invalidate = () => queryClient.invalidateQueries({ queryKey: trpc.assignee.pathKey() });
  const create = useMutation(
    trpc.assignee.createAgent.mutationOptions({
      meta: { errorToast: "Couldn't add the agent" },
      onSuccess: () => {
        setName('');
        invalidate();
      },
    }),
  );
  const remove = useMutation(
    trpc.assignee.deleteAgent.mutationOptions({
      meta: { errorToast: "Couldn't remove the agent" },
      onSuccess: () => {
        invalidate();
        queryClient.invalidateQueries({ queryKey: trpc.issue.pathKey() });
      },
    }),
  );
  const agents = (assignees ?? []).filter((a) => a.kind === 'agent');
  return (
    <section className="mt-10">
      <h1 className={SETTINGS_TITLE}>Agents</h1>
      <p className="mt-1 mb-6 text-sm text-muted-foreground">
        AI agents you can assign issues to, like a colleague. A connected Claude finds the issues
        assigned to its name when you ask it to.
      </p>
      {agents.length > 0 && (
        <ul className="mb-3 divide-y divide-border rounded-md border border-border">
          {agents.map((a) => (
            <li key={a.id} className="flex h-9 items-center gap-2 px-3">
              <AgentImage agent={a} />
              <span className="flex-1 truncate">{a.name}</span>
              <span className="text-xs text-muted-foreground">
                {a.issueCount} {a.issueCount === 1 ? 'issue' : 'issues'}
              </span>
              <Button
                variant="ghost"
                size="sm"
                disabled={remove.isPending}
                onClick={() => remove.mutate({ id: a.id })}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim() && !create.isPending) create.mutate({ name });
        }}
      >
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="New agent, e.g. Claude"
          maxLength={60}
          className="max-w-64"
        />
        <Button type="submit" variant="outline" disabled={!name.trim() || create.isPending}>
          Add agent
        </Button>
      </form>
    </section>
  );
}

function TrashSection() {
  const trpc = useTRPC();
  const { data } = useQuery(trpc.issue.trash.queryOptions());
  return (
    <section className="mt-10">
      <h2 className="text-sm font-medium">Trash</h2>
      {/* 30 = TRASH_RETENTION_DAYS in the server's services/issues.ts. */}
      <p className="mb-3 mt-1 text-sm text-muted-foreground">
        Deleted issues go to the trash, where they can be restored with their comments and history
        for 30 days. After that they are deleted for good.
      </p>
      <Button variant="outline" asChild>
        <Link to="/trash">
          <Trash2 /> Open trash{data?.length ? ` (${data.length})` : ''}
        </Link>
      </Button>
    </section>
  );
}

function CalendarSection() {
  const { isServerOwner } = useRole();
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
      <h1 className={SETTINGS_TITLE}>Calendar</h1>
      <p className="mt-1 mb-6 text-sm text-muted-foreground">
        See this workspace's open issues on their due dates in your own calendar app. Changes can
        take from a few minutes (Apple) to a few hours (Google) to show up there.
      </p>

      {error && <p className="text-sm text-destructive">Couldn't load the feed: {error.message}</p>}

      {url && webcal && (
        <>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              readOnly
              value={url.href}
              aria-label="Calendar feed URL"
              className="font-mono desk:text-xs"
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
              : 'The URL is yours alone and contains a secret: anyone with it can read the due tasks. It stops working if you leave the workspace.' +
                (isServerOwner
                  ? ` To revoke it, ${
                      isFirstWorkspace
                        ? 'set CALENDAR_TOKEN to a new value.'
                        : 'change SESSION_SECRET, which also signs everyone out.'
                    }`
                  : '')}
          </p>
        </>
      )}
    </section>
  );
}
