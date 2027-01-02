import { cn } from 'cn';
import { CalendarDays, CalendarX2, Clock, X } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { formatMonthDay, formatTime } from '../lib/dates';

/**
 * A pill-shaped property button for the phone layouts (the create sheet, the issue page). `empty` dims it, for an unset property that shows its name instead. Forwards
 * its props and ref: `PopoverTrigger asChild` clones it.
 */
export function Chip({
  empty,
  variant = 'outline',
  className,
  ...props
}: { empty?: boolean; children: ReactNode } & ComponentProps<typeof Button>) {
  return (
    <Button
      type="button"
      variant={variant}
      className={cn(
        "h-9 shrink-0 gap-2 rounded-full px-3.5 text-base font-normal [&_svg:not([class*='size-'])]:size-4",
        empty && 'text-muted-foreground',
        className,
      )}
      {...props}
    />
  );
}

/**
 * The native date picker (a calendar sheet on iOS) is the best one on a phone, so the chip is
 * covered by a transparent `<input type="date">` that takes the tap. The picker has its own
 * "Reset" to clear, but it's easy to miss (and unreliable in the Home Screen app), so a set date
 * also gets an explicit × — sitting above the transparent input (`z-10`, after it in the DOM) so
 * its own tap lands on the button instead of falling through to the input and reopening the picker.
 */
export function DateChip({
  value,
  onChange,
  variant,
  label = 'Due date',
  overdue = false,
}: {
  value: string;
  onChange: (value: string) => void;
  variant?: ComponentProps<typeof Button>['variant'];
  /** Names the property: shown while it's unset, and the input's accessible name. */
  label?: string;
  overdue?: boolean;
}) {
  return (
    <div className="relative shrink-0">
      <Chip
        empty={!value}
        variant={variant}
        tabIndex={-1}
        aria-hidden
        className={cn(value && 'pr-7', overdue && 'text-destructive')}
      >
        {overdue ? <CalendarX2 /> : <CalendarDays />} {value ? formatMonthDay(value) : label}
      </Chip>
      <input
        type="date"
        autoComplete="off"
        aria-label={overdue ? `${label} (overdue)` : label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="absolute inset-0 size-full cursor-pointer text-base opacity-0"
      />
      {value && (
        <button
          type="button"
          aria-label={`Clear ${label.toLowerCase()}`}
          onClick={() => onChange('')}
          className="absolute inset-y-0 right-1 z-10 flex items-center px-1 text-muted-foreground"
        >
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}

/**
 * A due time, shown next to `DateChip` only once a date is set (a time alone means nothing). Same
 * transparent-native-input trick, with `<input type="time">`.
 */
export function TimeChip({
  value,
  onChange,
  variant,
  label = 'Time',
}: {
  value: string;
  onChange: (value: string) => void;
  variant?: ComponentProps<typeof Button>['variant'];
  label?: string;
}) {
  return (
    <div className="relative shrink-0">
      <Chip
        empty={!value}
        variant={variant}
        tabIndex={-1}
        aria-hidden
        className={value ? 'pr-7' : undefined}
      >
        <Clock /> {value ? formatTime(value) : label}
      </Chip>
      <input
        type="time"
        autoComplete="off"
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="absolute inset-0 size-full cursor-pointer text-base opacity-0"
      />
      {value && (
        <button
          type="button"
          aria-label={`Clear ${label.toLowerCase()}`}
          onClick={() => onChange('')}
          className="absolute inset-y-0 right-1 z-10 flex items-center px-1 text-muted-foreground"
        >
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}
