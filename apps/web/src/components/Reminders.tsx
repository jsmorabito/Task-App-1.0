import { useMutation, useQueryClient } from '@tanstack/react-query';
import { cn } from 'cn';
import { AlarmClock, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Kbd, KbdGroup } from '@/components/ui/kbd';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { addDays, fromISODate, toISODate, todayISO } from '../lib/dates';
import {
  formatReminder,
  formatReminderFull,
  parseReminder,
  reminderFromNow,
  reminderPresets,
} from '../lib/reminders';
import { toast } from '../lib/toast';
import { useTRPC, type IssueDetail } from '../lib/trpc';
import { SHORTCUTS } from '../lib/shortcuts';
import { useShortcut } from '../lib/useShortcut';
import { ShortcutKeys } from './ShortcutKeys';
import { Chip } from './Chip';
import { PhoneModal, phoneModalScrollProps } from './Picker';

/**
 * Linear's "Remind me": at the chosen time the issue lands in the inbox. Desktop: `ReminderControl`
 * (the header chip, the ⇧H menu, the custom-date dialog); phone: `ReminderPhoneModal`. Server side:
 * `services/reminders.ts`.
 */

export const REMIND_PLACEHOLDER = 'Try: 4 pm, 2 days, in 5 weeks…';

/** The current time, ticking every 30s, so "21 hours from now" stays true and a due chip goes. */
function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

export function useReminder(issue: IssueDetail) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const onSuccess = () =>
    Promise.all([
      queryClient.invalidateQueries(trpc.issue.get.queryFilter({ ref: issue.id })),
      queryClient.invalidateQueries(trpc.issue.get.queryFilter({ ref: issue.identifier })),
      queryClient.invalidateQueries(trpc.inbox.pathFilter()),
    ]);
  const set = useMutation(
    trpc.reminder.set.mutationOptions({
      meta: { errorToast: "Couldn't set the reminder" },
      onSuccess: (r) => {
        toast.success('Reminder set', {
          description: `You will receive a reminder on ${formatReminder(r.remindAt)}`,
        });
        return onSuccess();
      },
    }),
  );
  const clear = useMutation(
    trpc.reminder.clear.mutationOptions({
      meta: { errorToast: "Couldn't cancel the reminder" },
      onSuccess: () => {
        toast('Reminder canceled');
        return onSuccess();
      },
    }),
  );
  const now = useNow();
  // Hidden once due, even before the page refetches (by then it's in the inbox).
  const pending = issue.reminder && issue.reminder.remindAt > now ? issue.reminder : null;
  return {
    now,
    pending,
    set: (at: Date) => set.mutate({ ref: issue.id, remindAt: at.toISOString() }),
    clear: () => clear.mutate({ ref: issue.id }),
  };
}

/**
 * The desktop issue page's reminder controls, for the header: the "21 hours from now" chip (its
 * menu reschedules or cancels), the quick-pick popover (⇧H, or `open` from the page's "…" menu),
 * and the custom-date dialog.
 */
export function ReminderControl({
  issue,
  open,
  onOpenChange,
}: {
  issue: IssueDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const reminder = useReminder(issue);
  const [custom, setCustom] = useState(false);
  // Set by a menu item whose follow-up (the popover, the dialog) must open only once the menu has
  // closed and given up focus; opened earlier, the menu's focus return would dismiss it at once.
  const next = useRef<'popover' | 'custom' | null>(null);
  const afterClose = (e: Event) => {
    if (!next.current) return;
    e.preventDefault();
    if (next.current === 'popover') onOpenChange(true);
    else setCustom(true);
    next.current = null;
  };

  useShortcut(SHORTCUTS.remind, () => onOpenChange(true));

  return (
    <>
      <Popover open={open} onOpenChange={onOpenChange}>
        <PopoverAnchor asChild>
          <div className="flex items-center">
            {reminder.pending && (
              <DropdownMenu>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="outline"
                        size="sm"
                        className="text-primary hover:text-primary aria-expanded:text-primary"
                      >
                        <AlarmClock />
                        {reminderFromNow(reminder.pending.remindAt, reminder.now)}
                      </Button>
                    </DropdownMenuTrigger>
                  </TooltipTrigger>
                  <TooltipContent>{formatReminderFull(reminder.pending.remindAt)}</TooltipContent>
                </Tooltip>
                <DropdownMenuContent align="end" className="min-w-52" onCloseAutoFocus={afterClose}>
                  <DropdownMenuItem onSelect={() => (next.current = 'popover')}>
                    <AlarmClock /> Reschedule reminder
                    <DropdownMenuShortcut>⇧H</DropdownMenuShortcut>
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={reminder.clear}>
                    <X /> Cancel reminder
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </PopoverAnchor>
        <PopoverContent
          align="end"
          className="w-96 gap-0 p-0"
          onCloseAutoFocus={(e) => {
            if (next.current !== 'custom') return;
            e.preventDefault();
            next.current = null;
            setCustom(true);
          }}
        >
          <ReminderMenu
            now={reminder.now}
            onPick={(at) => {
              onOpenChange(false);
              reminder.set(at);
            }}
            onCustom={() => {
              next.current = 'custom';
              onOpenChange(false);
            }}
          />
        </PopoverContent>
      </Popover>
      <CustomReminderDialog
        open={custom}
        onOpenChange={setCustom}
        initial={reminder.pending?.remindAt}
        onApply={(at) => {
          setCustom(false);
          reminder.set(at);
        }}
      />
    </>
  );
}

/**
 * The quick-pick list: a field that reads typed times ("4 pm", "2 days", "in 5 weeks"), Linear's
 * four presets, and "Custom…".
 */
function ReminderMenu({
  now,
  onPick,
  onCustom,
}: {
  now: Date;
  onPick: (at: Date) => void;
  onCustom: () => void;
}) {
  const [query, setQuery] = useState('');
  const parsed = useMemo(() => parseReminder(query, now), [query, now]);
  const presets = reminderPresets(now).filter(
    (p) => !query || p.label.toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <Command shouldFilter={false} loop className="rounded-lg!">
      <CommandInput value={query} onValueChange={setQuery} placeholder={REMIND_PLACEHOLDER} />
      <CommandList>
        <CommandGroup>
          {parsed && (
            <ReminderItem value="parsed" at={parsed} onSelect={() => onPick(parsed)}>
              {formatReminder(parsed)}
            </ReminderItem>
          )}
          {presets.map((p) => (
            <ReminderItem key={p.label} value={p.label} at={p.at} onSelect={() => onPick(p.at)}>
              {p.label}
            </ReminderItem>
          ))}
          <CommandItem value="custom" onSelect={onCustom}>
            <AlarmClock /> Custom…
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </Command>
  );
}

function ReminderItem({
  value,
  at,
  onSelect,
  children,
}: {
  value: string;
  at: Date;
  onSelect: () => void;
  children: ReactNode;
}) {
  return (
    <CommandItem value={value} onSelect={onSelect}>
      <AlarmClock />
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {value !== 'parsed' && (
        <span className="shrink-0 text-xs text-muted-foreground">{formatReminder(at)}</span>
      )}
    </CommandItem>
  );
}

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const MONTH_TITLE = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });
const pad = (n: number) => String(n).padStart(2, '0');

/** "Remind me about this issue on": two months of calendar and a time, like Linear's dialog. */
function CustomReminderDialog({
  open,
  onOpenChange,
  initial,
  onApply,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial?: Date;
  onApply: (at: Date) => void;
}) {
  const [day, setDay] = useState(todayISO);
  const [time, setTime] = useState('09:00');
  // First day of the left-hand month.
  const [month, setMonth] = useState(() => todayISO().slice(0, 8) + '01');

  // Starts from the pending reminder when rescheduling, else today at 9:00 — once, as it opens.
  // Not on every change of `initial`: each refetch of the issue (window focus) makes a new Date,
  // and resetting then would throw away what the owner has picked.
  const initialRef = useRef(initial);
  initialRef.current = initial;
  useEffect(() => {
    if (!open) return;
    const start = initialRef.current;
    const iso = toISODate(start ?? new Date());
    setDay(iso);
    setTime(start ? `${pad(start.getHours())}:${pad(start.getMinutes())}` : '09:00');
    setMonth(iso.slice(0, 8) + '01');
  }, [open]);

  const [h, m] = time.split(':').map(Number);
  const at = time ? fromISODate(day) : null;
  at?.setHours(h ?? 9, m ?? 0);
  const valid = !!at && at.getTime() > Date.now();

  const shift = (months: number) => {
    const d = fromISODate(month);
    d.setMonth(d.getMonth() + months);
    setMonth(toISODate(d));
  };
  const second = (() => {
    const d = fromISODate(month);
    d.setMonth(d.getMonth() + 1);
    return toISODate(d);
  })();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl" aria-describedby={undefined}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) onApply(at);
          }}
          className="flex flex-col gap-4"
        >
          <DialogTitle className="flex items-center gap-2">
            <AlarmClock className="size-4" /> Remind me about this issue on
          </DialogTitle>
          <div className="relative flex gap-6">
            <div className="absolute top-0 right-0 flex gap-1">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Previous month"
                onClick={() => shift(-1)}
              >
                <ChevronLeft />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Next month"
                onClick={() => shift(1)}
              >
                <ChevronRight />
              </Button>
            </div>
            <MonthGrid first={month} selected={day} onSelect={setDay} />
            <MonthGrid first={second} selected={day} onSelect={setDay} className="max-sm:hidden" />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">At</span>
            <Input
              type="time"
              required
              value={time}
              onChange={(e) => setTime(e.target.value)}
              className="w-32"
            />
            {at && !valid && <span className="text-destructive">That time has passed</span>}
          </label>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!valid}>
              Apply
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** One month, weeks from Sunday; days before today are disabled. `first` = its 1st, ISO. */
function MonthGrid({
  first,
  selected,
  onSelect,
  className,
}: {
  first: string;
  selected: string;
  onSelect: (iso: string) => void;
  className?: string;
}) {
  const start = fromISODate(first);
  const days = new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();
  const today = todayISO();
  const cells = [
    ...Array.from({ length: start.getDay() }, () => null),
    ...Array.from({ length: days }, (_, i) => addDays(first, i)),
  ];
  return (
    <div className={cn('flex-1', className)}>
      <div className="flex h-6 items-center text-sm font-medium">{MONTH_TITLE.format(start)}</div>
      <div className="mt-2 grid grid-cols-7 gap-y-1 text-center text-sm">
        {WEEKDAYS.map((w) => (
          <div key={w} className="pb-1 text-xs text-muted-foreground">
            {w}
          </div>
        ))}
        {cells.map((iso, i) =>
          iso ? (
            <Button
              key={iso}
              type="button"
              variant="ghost"
              size="icon"
              disabled={iso < today}
              aria-pressed={iso === selected}
              aria-label={fromISODate(iso).toDateString()}
              onClick={() => onSelect(iso)}
              className={cn(
                'mx-auto rounded-full font-normal',
                iso === today && 'font-semibold',
                iso === selected && 'bg-primary text-primary-foreground hover:bg-primary/90',
              )}
            >
              {Number(iso.slice(8))}
            </Button>
          ) : (
            <span key={`blank-${i}`} />
          ),
        )}
      </div>
    </div>
  );
}

/** The ⇧H hint, for the "…" menu item that opens the popover. */
export const RemindMeShortcut = () => <ShortcutKeys shortcut={SHORTCUTS.remind} />;

/**
 * The phone version, after Linear's iOS app: a modal card with the presets, "Custom…" (the
 * phone's own date-time picker), and "Cancel reminder" when one is set. Render inside a
 * controlled `Dialog.Root`.
 */
export function ReminderPhoneModal({ issue, onDone }: { issue: IssueDetail; onDone: () => void }) {
  const reminder = useReminder(issue);
  const [custom, setCustom] = useState('');
  const pick = (at: Date) => {
    reminder.set(at);
    onDone();
  };
  const customAt = custom ? new Date(custom) : null;
  const rowClass =
    "h-12 w-full justify-start gap-3 rounded-xl px-3 text-lg font-normal [&_svg:not([class*='size-'])]:size-5";
  return (
    <PhoneModal title={reminder.pending ? 'Reschedule reminder' : 'Remind me'}>
      {reminder.pending && (
        <p className="px-5 pt-1 text-base text-muted-foreground">
          Set for {formatReminder(reminder.pending.remindAt)}
        </p>
      )}
      <div
        onTouchMove={phoneModalScrollProps.onTouchMove}
        className={cn(phoneModalScrollProps.className, 'px-2 pt-1 pb-2')}
      >
        {reminderPresets(reminder.now).map((p) => (
          <Button
            key={p.label}
            type="button"
            variant="ghost"
            onClick={() => pick(p.at)}
            className={cn(rowClass, 'h-auto min-h-12 py-1.5')}
          >
            <AlarmClock />
            <span className="flex min-w-0 flex-1 flex-col text-left">
              <span className="truncate">{p.label}</span>
              <span className="truncate text-sm text-muted-foreground">{formatReminder(p.at)}</span>
            </span>
          </Button>
        ))}
        {/* A transparent native picker over the row, so the tap opens the phone's own. */}
        <div className="relative">
          <Button type="button" variant="ghost" tabIndex={-1} className={rowClass}>
            <AlarmClock />
            <span className="min-w-0 flex-1 truncate text-left">
              {customAt ? formatReminder(customAt) : 'Custom…'}
            </span>
          </Button>
          <input
            type="datetime-local"
            aria-label="Custom reminder time"
            value={custom}
            min={toISODate(new Date()) + 'T00:00'}
            onChange={(e) => setCustom(e.target.value)}
            className="absolute inset-0 size-full cursor-pointer opacity-0"
          />
        </div>
        {customAt && (
          <Button
            type="button"
            disabled={customAt.getTime() <= Date.now()}
            onClick={() => pick(customAt)}
            className="mt-1 h-11 w-full rounded-xl text-base"
          >
            Remind me {formatReminder(customAt)}
          </Button>
        )}
        {reminder.pending && (
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              reminder.clear();
              onDone();
            }}
            className={cn(rowClass, 'text-destructive')}
          >
            <X />
            <span className="flex-1 text-left">Cancel reminder</span>
          </Button>
        )}
      </div>
    </PhoneModal>
  );
}

/** The phone's reminder chip (in the properties panel), when one is set; opens the modal. */
export function ReminderChip({ issue, onOpen }: { issue: IssueDetail; onOpen: () => void }) {
  const reminder = useReminder(issue);
  if (!reminder.pending) return null;
  return (
    <Chip variant="secondary" onClick={onOpen} className="text-primary">
      <AlarmClock />
      {reminderFromNow(reminder.pending.remindAt, reminder.now)}
    </Chip>
  );
}
