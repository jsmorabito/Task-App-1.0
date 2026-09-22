import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { PRIORITIES, type StateType } from '../lib/meta';
import { useTRPC } from '../lib/trpc';
import { PriorityIcon, StatusIcon } from './Icons';
import { PickerField, type PickerOption } from './Picker';

/** `field`: a full-width button with the label, for forms. `icon`: just the icon, for list rows. */
type Variant = 'icon' | 'field';

type OpenProps = {
  /** Controlled mode, so a keyboard shortcut can open the picker. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Shown in the icon variant's tooltip, e.g. "P". */
  shortcut?: string;
};

const PRIORITY_OPTIONS: PickerOption<number>[] = PRIORITIES.map((p) => ({
  value: p.value,
  label: p.label,
  icon: <PriorityIcon priority={p.value} />,
}));

export function PriorityPicker({
  value,
  onChange,
  variant = 'field',
  open,
  onOpenChange,
  shortcut,
}: {
  value: number;
  onChange: (priority: number) => void;
  variant?: Variant;
} & OpenProps) {
  return (
    <PickerField
      variant={variant}
      label="Priority"
      value={value}
      options={PRIORITY_OPTIONS}
      onChange={onChange}
      placeholder="Set priority…"
      open={open}
      onOpenChange={onOpenChange}
      shortcut={shortcut}
    />
  );
}

/**
 * Statuses are per team, so the list is fetched (once, then cached) the first time the picker is
 * opened. It is fetched imperatively rather than with `useQuery`: a list has a picker on every
 * row, and an observer per row would all be notified on each update to the same cache entry.
 */
export function StatusPicker({
  teamId,
  stateId,
  state,
  onChange,
  variant = 'field',
  open,
  onOpenChange: onOpenChangeProp,
  shortcut,
}: {
  teamId: string;
  stateId: string;
  state: { name: string; type: StateType };
  onChange: (stateId: string) => void;
  variant?: Variant;
} & OpenProps) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const statesQuery = () => trpc.state.list.queryOptions({ teamId }, { staleTime: 60_000 });

  // Start from whatever another row of the same team already fetched.
  const [states, setStates] = useState(() => queryClient.getQueryData(statesQuery().queryKey));
  const [wanted, setWanted] = useState(false);

  useEffect(() => {
    if (!wanted && !open) return;
    let stale = false;
    queryClient.fetchQuery(statesQuery()).then(
      (data) => !stale && setStates(data),
      // On failure the list stays at the current status only; the mutation would fail anyway.
      () => {},
    );
    return () => {
      stale = true;
    };
    // `statesQuery` is rebuilt every render; `teamId` is all it depends on.
  }, [wanted, open, teamId, queryClient]);

  const current: PickerOption<string> = {
    value: stateId,
    label: state.name,
    icon: <StatusIcon type={state.type} />,
  };
  // Until the team's statuses arrive, the list is just the current one.
  const options = states
    ? states.map((s) => ({ value: s.id, label: s.name, icon: <StatusIcon type={s.type} /> }))
    : [current];

  return (
    <PickerField
      variant={variant}
      label="Status"
      value={stateId}
      options={options}
      fallback={current}
      onChange={onChange}
      placeholder="Change status…"
      open={open}
      onOpenChange={(next) => {
        if (next) setWanted(true);
        onOpenChangeProp?.(next);
      }}
      shortcut={shortcut}
    />
  );
}
