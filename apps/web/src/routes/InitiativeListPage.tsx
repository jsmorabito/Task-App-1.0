import { useQuery } from '@tanstack/react-query';
import { compareTargets, formatRange } from '@task-app/shared/fuzzy-date';
import { ChevronRight, SquarePen, Target } from 'lucide-react';
import { cn } from 'cn';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { CreateInitiativeDialog } from '../components/CreateInitiativeDialog';
import { InitiativeStatusIcon, PriorityIcon } from '../components/Icons';
import { EmptyState } from '../components/EmptyState';
import { Loading } from '../components/Loading';
import { RoundButton } from '../components/PhoneHeader';
import { TeamIcon } from '../components/TeamIcon';
import { todayISO } from '../lib/dates';
import { INITIATIVE_STATUS_ORDER, INITIATIVE_STATUSES, type InitiativeStatus } from '../lib/meta';
import { useTabTitle } from '../lib/tabs';
import { useTRPC, type RouterOutputs } from '../lib/trpc';
import { useIsPhone } from '../lib/useViewport';

type InitiativeListItem = RouterOutputs['initiative']['list'][number];

const STATUS_LABEL = new Map(INITIATIVE_STATUSES.map((s) => [s.value, s.label]));

/** Within a status: soonest target date (by its period's last day) first, none last, then name. */
const byTargetThenName = (a: InitiativeListItem, b: InitiativeListItem) =>
  (a.targetDate && b.targetDate
    ? compareTargets(a.targetDate, b.targetDate)
    : Number(!a.targetDate) - Number(!b.targetDate)) || a.name.localeCompare(b.name);

export function InitiativeListPage() {
  const trpc = useTRPC();
  const phone = useIsPhone();
  const { data: initiatives, isPending, error } = useQuery(trpc.initiative.list.queryOptions());
  const [creating, setCreating] = useState(false);
  useTabTitle('Initiatives');

  const groups = useMemo(() => {
    const byStatus = new Map<InitiativeStatus, InitiativeListItem[]>();
    for (const initiative of initiatives ?? []) {
      const items = byStatus.get(initiative.status) ?? [];
      items.push(initiative);
      byStatus.set(initiative.status, items);
    }
    return INITIATIVE_STATUS_ORDER.filter((s) => byStatus.has(s)).map((status) => ({
      status,
      items: byStatus.get(status)!.toSorted(byTargetThenName),
    }));
  }, [initiatives]);

  return (
    <div>
      {phone ? (
        <header className="sticky top-0 z-10 flex items-center justify-between bg-background/80 px-4 pt-3 pb-2 backdrop-blur-xl">
          <h1 className="text-3xl font-bold tracking-tight">Initiatives</h1>
          <RoundButton onClick={() => setCreating(true)} aria-label="New initiative">
            <SquarePen />
          </RoundButton>
        </header>
      ) : (
        <header className="sticky top-0 z-10 flex h-10 items-center gap-3 border-b border-border bg-background/90 px-4 backdrop-blur">
          <h1 className="flex-1 text-title font-semibold">Initiatives</h1>
          <Button size="xs" onClick={() => setCreating(true)}>
            New initiative
          </Button>
        </header>
      )}

      {error && (
        <p className="p-4 text-sm text-destructive">Couldn't load initiatives: {error.message}</p>
      )}
      {isPending && <Loading />}
      {initiatives?.length === 0 && (
        <EmptyState
          icon={Target}
          title="No initiatives yet"
          actions={<Button onClick={() => setCreating(true)}>New initiative</Button>}
        >
          An initiative is a bigger goal: it groups projects and tracks their progress together.
        </EmptyState>
      )}

      {groups.map((group) => (
        <section key={group.status}>
          <div
            className={cn(
              'flex items-center gap-2 bg-panel px-4 font-medium',
              phone ? 'h-10 text-base' : 'h-8 text-sm',
            )}
          >
            <InitiativeStatusIcon status={group.status} />
            {STATUS_LABEL.get(group.status)}
            <span className="text-muted-foreground">{group.items.length}</span>
          </div>
          {group.items.map((initiative) => (
            <Link
              key={initiative.id}
              to={`/initiative/${initiative.id}`}
              className={cn(
                'flex items-center gap-3 border-b border-border/60 px-4',
                phone ? 'h-14 text-base active:bg-accent' : 'h-9 hover:bg-accent',
              )}
            >
              <PriorityIcon priority={initiative.priority} />
              <span className="min-w-0 flex-1 truncate">{initiative.name}</span>
              {initiative.team && !phone && (
                <TeamIcon
                  icon={initiative.team.icon}
                  teamKey={initiative.team.key}
                  className="size-4 shrink-0 text-2xs"
                />
              )}
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                {initiative.progress.percent}%
              </span>
              {(initiative.startDate || initiative.targetDate) && (
                <span
                  className="shrink-0 text-right text-xs text-muted-foreground tabular-nums"
                  title={[initiative.startDate, initiative.targetDate].filter(Boolean).join(' → ')}
                >
                  {formatRange(initiative.startDate, initiative.targetDate, todayISO())}
                </span>
              )}
              {phone && <ChevronRight className="size-4 shrink-0 text-muted-foreground" />}
            </Link>
          ))}
        </section>
      ))}

      {creating && <CreateInitiativeDialog onClose={() => setCreating(false)} />}
    </div>
  );
}
