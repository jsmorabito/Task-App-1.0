import { useQuery } from '@tanstack/react-query';
import { useState, type ComponentProps, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { PRIORITIES, type StateType } from '../lib/meta';
import { useTRPC } from '../lib/trpc';
import { PriorityIcon, StatusIcon } from './Icons';
import { Picker, PickerField, type PickerOption } from './Picker';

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

// Rest props are forwarded because `Picker` clones its trigger via `PopoverTrigger asChild`: the
// open/close handlers and aria attributes arrive here and must reach the button.
function IconTrigger({
  label,
  shortcut,
  children,
  ...props
}: { label: string; shortcut?: string; children: ReactNode } & ComponentProps<typeof Button>) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={label}
      title={shortcut ? `${label} (${shortcut})` : label}
      {...props}
    >
      {children}
    </Button>
  );
}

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
  const label = PRIORITIES.find((p) => p.value === value)?.label ?? 'No priority';
  if (variant === 'field') {
    return (
      <PickerField
        value={value}
        options={PRIORITY_OPTIONS}
        onChange={onChange}
        placeholder="Set priority…"
        open={open}
        onOpenChange={onOpenChange}
      />
    );
  }
  return (
    <Picker
      value={value}
      options={PRIORITY_OPTIONS}
      onChange={onChange}
      placeholder="Set priority…"
      open={open}
      onOpenChange={onOpenChange}
    >
      <IconTrigger label={`Priority: ${label}`} shortcut={shortcut}>
        <PriorityIcon priority={value} />
      </IconTrigger>
    </Picker>
  );
}

/** Statuses are per team, so the list is fetched (once, then cached) the first time it's opened. */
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
  const [wanted, setWanted] = useState(false);
  const { data: states } = useQuery(
    trpc.state.list.queryOptions(
      { teamId },
      { enabled: wanted || open === true, staleTime: 60_000 },
    ),
  );

  const current: PickerOption<string> = {
    value: stateId,
    label: state.name,
    icon: <StatusIcon type={state.type} />,
  };
  // Until the team's statuses arrive, the list is just the current one.
  const options = states
    ? states.map((s) => ({ value: s.id, label: s.name, icon: <StatusIcon type={s.type} /> }))
    : [current];
  const onOpenChange = (next: boolean) => {
    if (next) setWanted(true);
    onOpenChangeProp?.(next);
  };

  if (variant === 'field') {
    return (
      <PickerField
        value={stateId}
        options={options}
        fallback={current}
        onChange={onChange}
        placeholder="Change status…"
        open={open}
        onOpenChange={onOpenChange}
      />
    );
  }
  return (
    <Picker
      value={stateId}
      options={options}
      onChange={onChange}
      placeholder="Change status…"
      open={open}
      onOpenChange={onOpenChange}
    >
      <IconTrigger label={`Status: ${state.name}`} shortcut={shortcut}>
        {current.icon}
      </IconTrigger>
    </Picker>
  );
}
