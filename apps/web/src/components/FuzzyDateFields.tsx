import {
  formatFuzzy,
  formatRange,
  isOverdue,
  RESOLUTIONS,
  type Resolution,
} from '@task-app/shared/fuzzy-date';
import { cn } from 'cn';
import { CalendarDays, CalendarArrowUp, X } from 'lucide-react';
import { useRef, useState, type ComponentProps } from 'react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { todayISO } from '../lib/dates';
import { Chip } from './Chip';
import { FuzzyDatePicker } from './FuzzyDatePicker';

/** The label of a fuzzy date with the token on hover; '' when unset. */
export const fuzzyLabel = (token: string | null | undefined, today = todayISO()) =>
  token ? formatFuzzy(token, today) : '';

/**
 * A fuzzy date as a desktop property: a full-width button showing its label (or `placeholder`),
 * opening `FuzzyDatePicker`. `overdue` marks a target whose whole period has passed.
 */
export function FuzzyDateField({
  value,
  onChange,
  label,
  placeholder = 'Set date',
  resolutions = [...RESOLUTIONS],
  target = false,
  className,
  open,
  onOpenChange,
}: {
  value: string | null;
  onChange: (token: string | null) => void;
  label: string;
  placeholder?: string;
  resolutions?: Resolution[];
  /** A target date: shown as overdue once its period has ended. */
  target?: boolean;
  className?: string;
  /** Controlled mode, so a shortcut (Ctrl⌥D) can open it. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const today = todayISO();
  const overdue = target && !!value && isOverdue(value, today);
  return (
    <FuzzyDatePicker
      value={value}
      onChange={onChange}
      label={label}
      resolutions={resolutions}
      align="end"
      open={open}
      onOpenChange={onOpenChange}
    >
      <Button
        type="button"
        variant="outline"
        aria-label={value ? `${label}: ${fuzzyLabel(value, today)}` : label}
        title={value ?? undefined}
        className={cn(
          'w-full justify-start font-normal',
          !value && 'text-muted-foreground',
          overdue && 'text-destructive',
          className,
        )}
      >
        <CalendarDays />
        {value ? fuzzyLabel(value, today) : placeholder}
        {overdue && <span className="sr-only">(overdue)</span>}
      </Button>
    </FuzzyDatePicker>
  );
}

/** A fuzzy date as a phone property chip (the issue's target). */
export function FuzzyDateChip({
  value,
  onChange,
  label,
  resolutions = [...RESOLUTIONS],
  variant,
}: {
  value: string | null;
  onChange: (token: string | null) => void;
  label: string;
  resolutions?: Resolution[];
  variant?: ComponentProps<typeof Button>['variant'];
}) {
  return (
    <div className="relative shrink-0">
      <FuzzyDatePicker value={value} onChange={onChange} label={label} resolutions={resolutions}>
        <Chip
          empty={!value}
          variant={variant}
          title={value ?? undefined}
          className={value ? 'pr-7' : undefined}
        >
          <CalendarArrowUp /> {value ? fuzzyLabel(value) : label}
        </Chip>
      </FuzzyDatePicker>
      {value && (
        <button
          type="button"
          aria-label={`Clear ${label.toLowerCase()}`}
          onClick={() => onChange(null)}
          className="absolute inset-y-0 right-1 z-10 flex items-center px-1 text-muted-foreground"
        >
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}

/**
 * A start + target pair as one phone chip, like Linear's iOS app: it reads `Jun 29 → H2 2026` (or
 * the one that is set), and its menu offers "Start date" / "Target date", each opening the picker.
 * The picker opens from the menu's `onCloseAutoFocus` — earlier, the menu's focus return would
 * dismiss it at once.
 */
export function DateRangeChip({
  start,
  target,
  onStartChange,
  onTargetChange,
  variant,
}: {
  start: string | null;
  target: string | null;
  onStartChange: (token: string | null) => void;
  onTargetChange: (token: string | null) => void;
  variant?: ComponentProps<typeof Button>['variant'];
}) {
  const [open, setOpen] = useState<'start' | 'target' | null>(null);
  const next = useRef<'start' | 'target' | null>(null);
  const today = todayISO();
  const text = formatRange(start, target, today);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Chip empty={!text} variant={variant} title={[start, target].filter(Boolean).join(' → ')}>
            <CalendarArrowUp /> {text || 'Target date'}
          </Chip>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          className="min-w-56"
          onCloseAutoFocus={(e) => {
            if (!next.current) return;
            e.preventDefault();
            setOpen(next.current);
            next.current = null;
          }}
        >
          <DropdownMenuItem onSelect={() => (next.current = 'start')} className="text-base">
            <CalendarArrowUp />
            {start ? `Start date: ${fuzzyLabel(start, today)}` : 'Add start date'}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => (next.current = 'target')} className="text-base">
            <CalendarDays />
            {target ? `Target date: ${fuzzyLabel(target, today)}` : 'Add target date'}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <FuzzyDatePicker
        label="Start date"
        value={start}
        onChange={onStartChange}
        open={open === 'start'}
        onOpenChange={(o) => setOpen(o ? 'start' : null)}
      />
      <FuzzyDatePicker
        label="Target date"
        value={target}
        onChange={onTargetChange}
        open={open === 'target'}
        onOpenChange={(o) => setOpen(o ? 'target' : null)}
      />
    </>
  );
}
