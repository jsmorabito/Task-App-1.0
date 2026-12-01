import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Tag } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Loading } from '../components/Loading';
import { PhoneHeader } from '../components/PhoneHeader';
import { ParentTeamField } from '../components/ParentTeamPicker';
import { TeamIcon, TeamIconPicker } from '../components/TeamIcon';
import { TeamStatuses } from '../components/TeamStatuses';
import { TeamTriageSwitch } from '../components/TriageSettings';
import { TriageRules } from '../components/TriageRules';
import { useTabTitle } from '../lib/tabs';
import { toast } from '../lib/toast';
import { useTRPC } from '../lib/trpc';
import { useIsPhone } from '../lib/useViewport';

/**
 * `/team/:teamKey/settings`, after Linear's team settings: a card of the team's name and icon,
 * its identifier and its parent team. Each field saves on its own — the name on blur or Enter, the
 * pickers on pick, the identifier after a confirmation (it renames every issue in the team).
 */
export function TeamSettingsPage() {
  const { teamKey = '' } = useParams();
  const trpc = useTRPC();
  const phone = useIsPhone();
  const queryClient = useQueryClient();
  const { data: teams, isPending, error } = useQuery(trpc.team.list.queryOptions());
  const team = teams?.find((t) => t.key === teamKey.toUpperCase());
  useTabTitle(team && `${team.name} settings`);
  const update = useMutation(
    trpc.team.update.mutationOptions({
      meta: { errorToast: "Couldn't change the team" },
      onSettled: () => queryClient.invalidateQueries(trpc.team.pathFilter()),
    }),
  );

  const navigate = useNavigate();
  const changeKey = useMutation(
    trpc.team.update.mutationOptions({
      meta: { errorToast: "Couldn't change the identifier" },
      onSuccess: (updated) => {
        // The new URL looks the team up by its new key: have it before the refetch lands.
        queryClient.setQueryData(trpc.team.list.queryKey(), (old) =>
          old?.map((t) => (t.id === updated.id ? { ...t, key: updated.key } : t)),
        );
        // Every identifier on screen just changed, so refetch everything (not `clear()`: AuthGate).
        void queryClient.invalidateQueries();
        navigate(`/team/${updated.key}/settings`, { replace: true });
        toast.success(`Issues are now ${updated.key}-…`, {
          description: 'The old identifiers still open them.',
        });
      },
    }),
  );

  const back = phone ? (
    <PhoneHeader fallback="/teams" />
  ) : (
    <div className="flex h-10 items-center px-4">
      <Button variant="ghost" size="sm" asChild className="-ml-2 text-muted-foreground">
        <Link to="/teams">
          <ChevronLeft /> Teams
        </Link>
      </Button>
    </div>
  );

  if (!team) {
    return (
      <div>
        {back}
        {isPending && <Loading />}
        {error && (
          <p className="p-4 text-sm text-destructive">Couldn't load teams: {error.message}</p>
        )}
        {teams && <p className="p-4 text-sm text-muted-foreground">No team “{teamKey}”.</p>}
      </div>
    );
  }

  return (
    <div>
      {back}
      <div className="mx-auto max-w-2xl px-4 pt-4 pb-12 desk:pt-8">
        <div className="mb-8 flex items-end justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            <TeamIcon icon={team.icon} teamKey={team.key} className="size-6 text-sm" />
            <h1 className="truncate text-xl font-semibold tracking-tight">{team.name}</h1>
          </div>
          <Button variant="ghost" size="sm" asChild className="-mr-2 shrink-0">
            <Link to={`/team/${team.key}`}>
              Team issues <ChevronRight />
            </Link>
          </Button>
        </div>

        <h2 className="mb-3 text-sm font-medium">General</h2>
        <div className="divide-y divide-border rounded-lg border border-border bg-panel">
          <Row label="Name" htmlFor="team-settings-name">
            <TeamIconPicker
              value={team.icon}
              onChange={(icon) => update.mutate({ id: team.id, icon })}
            >
              <Button
                variant="outline"
                size="icon"
                aria-label="Change team icon"
                className="size-7"
              >
                <TeamIcon icon={team.icon} teamKey={team.key} className="size-4 text-[10px]" />
              </Button>
            </TeamIconPicker>
            {/* Keyed by the saved name, so a rename from elsewhere (another tab) shows up. */}
            <NameInput
              key={team.name}
              name={team.name}
              onSave={(name, revert) => update.mutate({ id: team.id, name }, { onError: revert })}
            />
          </Row>
          <Row
            label="Identifier"
            htmlFor="team-settings-key"
            hint={`Used in issue IDs, like ${team.key}-1. 1-5 letters or digits.`}
          >
            <KeyInput
              key={team.key}
              teamKey={team.key}
              pending={changeKey.isPending}
              onSave={(key, done) =>
                changeKey.mutate({ id: team.id, key }, { onSuccess: done, onError: done })
              }
            />
          </Row>
          <Row label="Parent team" hint="Its views include this team's issues">
            <div className="w-full desk:w-56">
              <ParentTeamField
                teams={teams ?? []}
                teamId={team.id}
                value={team.parentId ?? ''}
                onChange={(parentId) => update.mutate({ id: team.id, parentId: parentId || null })}
              />
            </div>
          </Row>
        </div>

        <h2 className="mt-10 mb-3 text-sm font-medium">Triage</h2>
        <div className="divide-y divide-border rounded-lg border border-border bg-panel">
          <Row
            label="Triage"
            hint="Issues from Claude, webhooks and connectors wait here until you accept them"
          >
            <TeamTriageSwitch teamId={team.id} teamKey={team.key} />
          </Row>
        </div>
        {/* Shown while the team's triage is on (the component checks). */}
        <div className="mt-3">
          <TriageRules teamId={team.id} phone={phone} />
        </div>

        <h2 className="mt-10 text-sm font-medium">Issue statuses</h2>
        <p className="mt-1 mb-3 text-sm text-muted-foreground">
          The statuses this team's issues move through. Drag to reorder within a group.
        </p>
        <TeamStatuses teamId={team.id} phone={phone} />

        <h2 className="mt-10 text-sm font-medium">Labels</h2>
        <p className="mt-1 mb-3 text-sm text-muted-foreground">
          This team's labels and label groups; its sub-teams can use them too.
        </p>
        <Button variant="outline" asChild>
          <Link to={`/settings/labels?team=${team.key}`}>
            <Tag /> Manage labels
          </Link>
        </Button>
      </div>
    </div>
  );
}

function Row({
  label,
  hint,
  htmlFor,
  children,
}: {
  label: string;
  hint?: string;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2 px-4 py-3 desk:flex-row desk:items-center desk:justify-between">
      <div className="min-w-0">
        <label htmlFor={htmlFor} className="text-sm font-medium">
          {label}
        </label>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
      <div className="flex w-full items-center gap-2 desk:w-auto desk:shrink-0">{children}</div>
    </div>
  );
}

const KEY = /^[A-Z][A-Z0-9]{0,4}$/;

/**
 * The identifier: editing it shows a Change button (or Enter), which asks first, since every issue
 * in the team is renamed (TSK-12 → ENG-12). Esc puts the saved key back.
 */
function KeyInput({
  teamKey,
  pending,
  onSave,
}: {
  teamKey: string;
  pending: boolean;
  /** `done` closes the confirmation, whatever the outcome. */
  onSave: (key: string, done: () => void) => void;
}) {
  const [draft, setDraft] = useState(teamKey);
  const [confirming, setConfirming] = useState(false);
  const changed = draft !== teamKey;
  const valid = KEY.test(draft);
  return (
    <>
      <div className="flex w-full items-center gap-2 desk:w-56">
        <Input
          id="team-settings-key"
          aria-label="Identifier"
          value={draft}
          onChange={(e) =>
            setDraft(
              e.target.value
                .toUpperCase()
                .replace(/[^A-Z0-9]/g, '')
                .slice(0, 5),
            )
          }
          onKeyDown={(e) => {
            if (e.key === 'Enter' && changed && valid) setConfirming(true);
            if (e.key === 'Escape') setDraft(teamKey);
          }}
          aria-invalid={changed && !valid}
          className="min-w-0 flex-1 font-mono uppercase"
        />
        {changed && (
          <Button size="sm" disabled={!valid} onClick={() => setConfirming(true)}>
            Change
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Change the identifier to ${draft}?`}
        description={
          <>
            Every issue in this team is renamed, like {teamKey}-1 → {draft}-1. Links and notes that
            use the old identifiers keep working.
          </>
        }
        confirmLabel="Change identifier"
        pending={pending}
        onConfirm={() => onSave(draft, () => setConfirming(false))}
      />
    </>
  );
}

/** Saves on blur or Enter; Esc (or clearing it) puts the saved name back. */
function NameInput({
  name,
  onSave,
}: {
  name: string;
  /** `revert` puts the saved name back: a failed save doesn't change `name`, so no remount. */
  onSave: (name: string, revert: () => void) => void;
}) {
  const [draft, setDraft] = useState(name);
  const save = () => {
    const next = draft.trim();
    if (next && next !== name) onSave(next, () => setDraft(name));
    else setDraft(name);
  };
  return (
    <Input
      id="team-settings-name"
      value={draft}
      maxLength={100}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          setDraft(name);
          // Blur after the reset has rendered, so `save` sees the saved name.
          const input = e.currentTarget;
          requestAnimationFrame(() => input.blur());
        }
      }}
      className="w-full desk:w-56"
    />
  );
}
