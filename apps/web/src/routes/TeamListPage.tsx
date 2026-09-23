import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight, SquarePen } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { CreateTeamDialog } from '../components/CreateTeamDialog';
import { RoundButton } from '../components/PhoneHeader';
import { TeamIcon, TeamIconPicker } from '../components/TeamIcon';
import { useTRPC, type RouterOutputs } from '../lib/trpc';
import { useIsPhone } from '../lib/useViewport';

type Team = RouterOutputs['team']['list'][number];

/**
 * `/teams`: every team, each opening its issue list (a click on its icon changes the icon), and
 * where new teams are created. On phones it follows Linear's iOS Teams screen: a big title with a
 * round compose button, and tall rows.
 */
export function TeamListPage() {
  const trpc = useTRPC();
  const phone = useIsPhone();
  const { data: teams, isPending, error } = useQuery(trpc.team.list.queryOptions());
  const [creating, setCreating] = useState(false);
  const queryClient = useQueryClient();
  const update = useMutation(
    trpc.team.update.mutationOptions({
      onSettled: () => queryClient.invalidateQueries(trpc.team.pathFilter()),
    }),
  );
  // The row's icon is a button that changes it; the rest of the row opens the team. A button
  // can't nest inside a link, so the row is a div with the two side by side (like issue rows).
  const iconButton = (team: Team, size: 'sm' | 'lg') => (
    <TeamIconPicker value={team.icon} onChange={(icon) => update.mutate({ id: team.id, icon })}>
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Change ${team.name} icon`}
        className={size === 'lg' ? 'size-11 rounded-xl' : 'size-7'}
      >
        <TeamIcon
          icon={team.icon}
          teamKey={team.key}
          className={size === 'lg' ? 'size-6 text-sm' : 'size-4 text-[10px]'}
        />
      </Button>
    </TeamIconPicker>
  );

  const status = (
    <>
      {error && (
        <p className="p-4 text-sm text-destructive">Couldn't load teams: {error.message}</p>
      )}
      {isPending && <p className="p-4 text-sm text-muted-foreground">Loading…</p>}
      {update.error && (
        <p className="p-4 text-sm text-destructive">
          Couldn't change the icon: {update.error.message}
        </p>
      )}
    </>
  );
  const dialog = creating && <CreateTeamDialog onClose={() => setCreating(false)} />;

  if (phone) {
    return (
      <div>
        <header className="sticky top-0 z-10 flex items-center justify-between bg-background/80 px-4 pt-3 pb-2 backdrop-blur-xl">
          <h1 className="text-3xl font-bold tracking-tight">Teams</h1>
          <RoundButton onClick={() => setCreating(true)} aria-label="New team">
            <SquarePen />
          </RoundButton>
        </header>
        {status}
        <nav className="flex flex-col px-2 pt-2">
          {teams?.map((team) => (
            <div key={team.id} className="flex h-14 items-center gap-1 rounded-xl">
              {iconButton(team, 'lg')}
              <Link
                to={`/team/${team.key}`}
                className="flex h-full min-w-0 flex-1 items-center gap-4 rounded-xl px-2 text-lg active:bg-accent"
              >
                <span className="min-w-0 flex-1 truncate">{team.name}</span>
                <ChevronRight className="size-4 text-muted-foreground" />
              </Link>
            </div>
          ))}
        </nav>
        {dialog}
      </div>
    );
  }

  return (
    <div>
      <header className="sticky top-0 z-10 flex h-10 items-center gap-3 border-b border-border bg-background/90 px-4 backdrop-blur">
        <h1 className="flex-1 text-sm font-medium">Teams</h1>
        <Button size="xs" onClick={() => setCreating(true)}>
          New team
        </Button>
      </header>
      {status}
      {teams?.map((team) => (
        <div
          key={team.id}
          className="flex h-9 items-center gap-1 border-b border-border/60 pl-2.5 hover:bg-accent"
        >
          {iconButton(team, 'sm')}
          <Link
            to={`/team/${team.key}`}
            className="flex h-full min-w-0 flex-1 items-center gap-3 pr-4 pl-1"
          >
            <span className="min-w-0 flex-1 truncate">{team.name}</span>
            <span className="shrink-0 font-mono text-xs text-muted-foreground">{team.key}</span>
          </Link>
        </div>
      ))}
      {dialog}
    </div>
  );
}
