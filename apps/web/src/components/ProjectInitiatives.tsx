import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { cn } from 'cn';
import { Plus, Target, X } from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useKeepsPage } from '../lib/sidebar';
import { useTRPC } from '../lib/trpc';
import { Chip } from './Chip';
import { AddInitiativePicker } from './IssuePickers';

/** Left out for someone who doesn't use initiatives, unless this project is in one. */
export function useShowsInitiatives(projectId: string) {
  const trpc = useTRPC();
  const keeps = useKeepsPage('initiatives');
  const { data } = useQuery(trpc.initiative.list.queryOptions({ projectId }));
  return keeps || !!data?.length;
}

/**
 * The initiatives a project belongs to, on the project page: each links to its initiative and can
 * be removed; "Add to initiative" lists the others. Desktop = the sidebar field's contents; phone =
 * 44px rows plus a chip, like the page's other phone controls.
 */
export function ProjectInitiatives({
  projectId,
  phone,
  open,
  onOpenChange,
}: {
  projectId: string;
  phone?: boolean;
  /** Controls "Add to initiative", so a shortcut (P then N) can open it. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { data: initiatives } = useQuery(trpc.initiative.list.queryOptions({ projectId }));
  const refresh = () => queryClient.invalidateQueries(trpc.initiative.pathFilter());
  const add = useMutation(trpc.initiative.addProject.mutationOptions({ onSuccess: refresh }));
  const remove = useMutation(trpc.initiative.removeProject.mutationOptions({ onSuccess: refresh }));
  const linked = (initiatives ?? []).map((i) => i.id);
  const pick = (initiativeId: string) => add.mutate({ initiativeId, projectId });

  return (
    <div className="flex flex-col">
      {initiatives?.map((initiative) => (
        <div
          key={initiative.id}
          className={cn('flex items-center gap-1', phone ? 'h-11 text-base' : 'h-7')}
        >
          <Link
            to={`/initiative/${initiative.id}`}
            className={cn(
              'flex h-full min-w-0 flex-1 items-center gap-2 rounded-md',
              phone ? 'active:bg-accent' : 'px-1 hover:bg-accent',
            )}
          >
            <Target size={14} className="shrink-0 text-muted-foreground" />
            <span className="truncate">{initiative.name}</span>
          </Link>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size={phone ? 'icon' : 'icon-xs'}
                disabled={remove.isPending}
                onClick={() => remove.mutate({ initiativeId: initiative.id, projectId })}
                aria-label={`Remove from ${initiative.name}`}
                className="shrink-0 text-muted-foreground"
              >
                <X />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Remove from initiative</TooltipContent>
          </Tooltip>
        </div>
      ))}
      <AddInitiativePicker exclude={linked} onPick={pick} open={open} onOpenChange={onOpenChange}>
        {phone ? (
          <Chip variant="secondary" empty className="mt-1 self-start">
            <Plus /> Add to initiative
          </Chip>
        ) : (
          <Button
            variant="ghost"
            size="xs"
            className="self-start px-1 text-muted-foreground"
            disabled={add.isPending}
          >
            <Plus /> Add to initiative
          </Button>
        )}
      </AddInitiativePicker>
    </div>
  );
}
