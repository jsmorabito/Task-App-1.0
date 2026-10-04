import { ListTree } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { RouterOutputs } from '../lib/trpc';
import { eligibleParents } from '../lib/teamTree';
import { Picker, PickerField, type PickerOption } from './Picker';
import { TeamIcon } from './TeamIcon';

type Team = RouterOutputs['team']['list'][number];

const NO_PARENT: PickerOption<string> = {
  value: '',
  label: 'No parent team',
  icon: <ListTree className="text-muted-foreground" />,
};

/** "No parent team" plus every team `teamId` (undefined = a new team) may be nested under. */
function parentOptions(teams: Team[], teamId?: string): PickerOption<string>[] {
  return [
    NO_PARENT,
    ...eligibleParents(teams, teamId).map((t) => ({
      value: t.id,
      label: t.name,
      keywords: [t.key],
      indent: t.depth,
      icon: <TeamIcon icon={t.icon} teamKey={t.key} className="size-3.5 text-[9px]" />,
    })),
  ];
}

/**
 * The "Parent team" field of the create-team dialog and team settings (Linear's "Team
 * hierarchy"). `''` = none; `teamId` = the team being edited (undefined = a new one).
 */
export function ParentTeamField({
  teams,
  teamId,
  value,
  onChange,
}: {
  teams: Team[];
  teamId?: string;
  value: string;
  onChange: (parentId: string) => void;
}) {
  return (
    <PickerField
      value={value}
      options={parentOptions(teams, teamId)}
      fallback={NO_PARENT}
      onChange={onChange}
      label="Parent team"
      placeholder="Parent team…"
      searchable
    />
  );
}

/**
 * Nest `team` under another, or un-nest it, from a row of the Teams page: a quiet icon button whose
 * tooltip names the current parent.
 */
export function ParentTeamButton({
  team,
  teams,
  onChange,
  className,
}: {
  team: Team;
  teams: Team[];
  onChange: (parentId: string | null) => void;
  className?: string;
}): ReactNode {
  const parent = teams.find((t) => t.id === team.parentId);
  const hint = parent ? `Sub-team of ${parent.name}` : 'Set parent team';
  return (
    <Picker
      value={team.parentId ?? ''}
      options={parentOptions(teams, team.id)}
      onChange={(id) => onChange(id || null)}
      title="Parent team"
      placeholder="Parent team…"
      searchable
      align="end"
    >
      <TooltipButton hint={hint} className={className} />
    </Picker>
  );
}

/** The trigger: forwards the props and ref `Picker` injects (see `Picker`'s `children`). */
function TooltipButton({
  hint,
  className,
  ...props
}: { hint: string; className?: string } & ComponentProps<typeof Button>) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={hint}
          className={className ?? 'text-muted-foreground'}
          {...props}
        >
          <ListTree />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  );
}
