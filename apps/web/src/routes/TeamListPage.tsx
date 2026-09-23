import { useQuery } from '@tanstack/react-query';
import { cn } from 'cn';
import { ChevronRight, SquarePen } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { CreateTeamDialog } from '../components/CreateTeamDialog';
import { RoundButton } from '../components/PhoneHeader';
import { useTRPC } from '../lib/trpc';
import { useIsPhone } from '../lib/useViewport';

/** A team's avatar: its key's first letter on a quiet tile (teams have no icon of their own yet). */
function TeamTile({ teamKey, className }: { teamKey: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'flex shrink-0 items-center justify-center rounded-md bg-muted font-semibold text-muted-foreground',
        className,
      )}
    >
      {teamKey[0]}
    </span>
  );
}

/**
 * `/teams`: every team, each opening its issue list, and where new teams are created. On phones
 * it follows Linear's iOS Teams screen: a big title with a round compose button, and tall rows.
 */
export function TeamListPage() {
  const trpc = useTRPC();
  const phone = useIsPhone();
  const { data: teams, isPending, error } = useQuery(trpc.team.list.queryOptions());
  const [creating, setCreating] = useState(false);

  const status = (
    <>
      {error && (
        <p className="p-4 text-sm text-destructive">Couldn't load teams: {error.message}</p>
      )}
      {isPending && <p className="p-4 text-sm text-muted-foreground">Loading…</p>}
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
            <Link
              key={team.id}
              to={`/team/${team.key}`}
              className="flex h-14 items-center gap-4 rounded-xl px-2 text-lg active:bg-accent"
            >
              <TeamTile teamKey={team.key} className="size-7 text-sm" />
              <span className="min-w-0 flex-1 truncate">{team.name}</span>
              <ChevronRight className="size-4 text-muted-foreground" />
            </Link>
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
        <Link
          key={team.id}
          to={`/team/${team.key}`}
          className="flex h-9 items-center gap-3 border-b border-border/60 px-4 hover:bg-accent"
        >
          <TeamTile teamKey={team.key} className="size-5 text-xs" />
          <span className="min-w-0 flex-1 truncate">{team.name}</span>
          <span className="shrink-0 font-mono text-xs text-muted-foreground">{team.key}</span>
        </Link>
      ))}
      {dialog}
    </div>
  );
}
