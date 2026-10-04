import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Loading } from '../components/Loading';
import { PhoneHeader } from '../components/PhoneHeader';
import { ParentTeamField } from '../components/ParentTeamPicker';
import { TeamIcon, TeamIconPicker } from '../components/TeamIcon';
import { useTabTitle } from '../lib/tabs';
import { useTRPC } from '../lib/trpc';
import { useIsPhone } from '../lib/useViewport';

/**
 * `/team/:teamKey/settings`, after Linear's team settings: a card of the team's name and icon,
 * its identifier (read-only: changing it would renumber every issue) and its parent team. Each
 * field saves on its own — the name on blur or Enter, the pickers on pick.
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
      <div className="mx-auto max-w-2xl px-4 pt-4 pb-12 md:pt-8">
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
          <Row label="Identifier" hint={`Used in issue IDs, like ${team.key}-1`}>
            <Input value={team.key} readOnly disabled className="w-full font-mono md:w-56" />
          </Row>
          <Row label="Parent team" hint="Its views include this team's issues">
            <div className="w-full md:w-56">
              <ParentTeamField
                teams={teams ?? []}
                teamId={team.id}
                value={team.parentId ?? ''}
                onChange={(parentId) => update.mutate({ id: team.id, parentId: parentId || null })}
              />
            </div>
          </Row>
        </div>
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
    <div className="flex flex-col gap-2 px-4 py-3 md:flex-row md:items-center md:justify-between">
      <div className="min-w-0">
        <label htmlFor={htmlFor} className="text-sm font-medium">
          {label}
        </label>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
      <div className="flex w-full items-center gap-2 md:w-auto md:shrink-0">{children}</div>
    </div>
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
      className="w-full md:w-56"
    />
  );
}
