import {
  monthName,
  parseFuzzy,
  RESOLUTIONS,
  toToken,
  type Resolution,
} from '@task-app/shared/fuzzy-date';
import { cn } from 'cn';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { addMonths, monthGrid, todayISO } from '../lib/dates';
import { useIsPhone } from '../lib/useViewport';
import { PhoneModal } from './Picker';

const TAB_LABEL: Record<Resolution, string> = {
  day: 'Day',
  month: 'Month',
  quarter: 'Quarter',
  half: 'Half-year',
  year: 'Year',
};
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_TITLE = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });
const YEARS_PER_PAGE = 12;

/** Every resolution but a day: what an issue's target allows (a day is its due date). */
export const ISSUE_TARGET_RESOLUTIONS: Resolution[] = ['month', 'quarter', 'half', 'year'];

/**
 * Linear's fuzzy date picker: a tab per allowed resolution (Day / Month / Quarter / Half-year /
 * Year), each a grid of periods with year (or month) navigation, and Clear. `value` and `onChange`
 * speak tokens (`2026-Q4`, see `@task-app/shared/fuzzy-date`). A popover on desktop, a modal card on
 * phones. `children` is the trigger and must forward its props and ref (`Button` does).
 */
export function FuzzyDatePicker({
  value,
  onChange,
  label,
  resolutions = [...RESOLUTIONS],
  align = 'start',
  open: openProp,
  onOpenChange,
  children,
}: {
  value: string | null;
  onChange: (token: string | null) => void;
  /** The phone modal's heading and the dialog's name, e.g. "Target date". */
  label: string;
  resolutions?: Resolution[];
  align?: 'start' | 'center' | 'end';
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Leave out when the picker is only opened through `open` (from a menu). */
  children?: ReactNode;
}) {
  const [innerOpen, setInnerOpen] = useState(false);
  const open = openProp ?? innerOpen;
  const changeOpen = (next: boolean) => {
    setInnerOpen(next);
    onOpenChange?.(next);
  };
  const phone = useIsPhone();
  const pick = (token: string | null) => {
    changeOpen(false);
    if (token !== value) onChange(token);
  };

  if (phone) {
    return (
      <DialogPrimitive.Root open={open} onOpenChange={changeOpen}>
        {children && <DialogPrimitive.Trigger asChild>{children}</DialogPrimitive.Trigger>}
        {open && (
          <PhoneModal title={label}>
            <Calendar value={value} resolutions={resolutions} onPick={pick} phone />
          </PhoneModal>
        )}
      </DialogPrimitive.Root>
    );
  }

  return (
    <Popover open={open} onOpenChange={changeOpen}>
      {children ? (
        <PopoverTrigger asChild>{children}</PopoverTrigger>
      ) : (
        // Something to anchor to when opened from elsewhere.
        <PopoverTrigger asChild>
          <span aria-hidden className="block h-0 w-full" />
        </PopoverTrigger>
      )}
      <PopoverContent align={align} aria-label={label} className="w-80 gap-0 p-0">
        <Calendar value={value} resolutions={resolutions} onPick={pick} />
      </PopoverContent>
    </Popover>
  );
}

/** The picker's body: resolution tabs, a page of periods, Clear. */
function Calendar({
  value,
  resolutions,
  onPick,
  phone = false,
}: {
  value: string | null;
  resolutions: Resolution[];
  onPick: (token: string | null) => void;
  phone?: boolean;
}) {
  const today = todayISO();
  const current = value ? parseFuzzy(value) : null;
  const [tab, setTab] = useState<Resolution>(() =>
    current && resolutions.includes(current.resolution) ? current.resolution : resolutions[0]!,
  );
  // The page shown: a month's first day on the Day tab, else a year (its Jan 1st).
  const [page, setPage] = useState(() => (current?.start ?? today).slice(0, 8) + '01');
  const year = Number(page.slice(0, 4));
  const yearsFrom = year - (year % YEARS_PER_PAGE);

  const step = (dir: 1 | -1) => {
    if (tab === 'day') setPage(addMonths(page, dir));
    else if (tab === 'year') setPage(`${year + dir * YEARS_PER_PAGE}-01-01`);
    else setPage(`${year + dir}-01-01`);
  };
  const heading =
    tab === 'day'
      ? MONTH_TITLE.format(new Date(year, Number(page.slice(5, 7)) - 1, 1))
      : tab === 'year'
        ? `${yearsFrom} – ${yearsFrom + YEARS_PER_PAGE - 1}`
        : String(year);

  // Each cell is a token; the grid's shape depends on the tab.
  const cells: { token: string; label: ReactNode; muted?: boolean; hint?: string }[] =
    tab === 'day'
      ? monthGrid(page).map((iso) => ({
          token: iso,
          label: Number(iso.slice(8)),
          muted: iso.slice(0, 7) !== page.slice(0, 7),
        }))
      : tab === 'month'
        ? Array.from({ length: 12 }, (_, i) => ({
            token: `${year}-${String(i + 1).padStart(2, '0')}`,
            label: monthName(i + 1),
          }))
        : tab === 'quarter'
          ? [1, 2, 3, 4].map((q) => ({
              token: `${year}-Q${q}`,
              label: `Q${q}`,
              hint: `${monthName(q * 3 - 2)} – ${monthName(q * 3)}`,
            }))
          : tab === 'half'
            ? [1, 2].map((h) => ({
                token: `${year}-H${h}`,
                label: `H${h}`,
                hint: `${monthName(h * 6 - 5)} – ${monthName(h * 6)}`,
              }))
            : Array.from({ length: YEARS_PER_PAGE }, (_, i) => ({
                token: String(yearsFrom + i),
                label: yearsFrom + i,
              }));
  const columns = { day: 7, month: 3, quarter: 2, half: 2, year: 3 }[tab];
  const now = toToken(today, tab);

  return (
    <div className={cn('flex flex-col', phone ? 'gap-3 px-3 pt-3 pb-4' : 'gap-2 p-2')}>
      {resolutions.length > 1 && (
        <div
          role="group"
          aria-label="Precision"
          className="-mx-1 flex gap-1 overflow-x-auto px-1 [scrollbar-width:none]"
        >
          {resolutions.map((r) => (
            <Button
              key={r}
              type="button"
              variant={tab === r ? 'secondary' : 'ghost'}
              size={phone ? 'default' : 'sm'}
              aria-pressed={tab === r}
              onClick={() => setTab(r)}
              className={cn(
                'shrink-0 rounded-full',
                phone && 'h-10 border border-border px-4 text-base font-normal',
              )}
            >
              {TAB_LABEL[r]}
            </Button>
          ))}
        </div>
      )}

      <div className="flex items-center gap-1">
        <span className={cn('flex-1 pl-1 font-medium', phone ? 'text-lg' : 'text-sm')}>
          {heading}
        </span>
        <Button
          type="button"
          variant="ghost"
          size={phone ? 'icon-lg' : 'icon-sm'}
          aria-label="Previous"
          onClick={() => step(-1)}
          className="text-primary"
        >
          <ChevronLeft />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size={phone ? 'icon-lg' : 'icon-sm'}
          aria-label="Next"
          onClick={() => step(1)}
          className="text-primary"
        >
          <ChevronRight />
        </Button>
      </div>

      <div
        className="grid gap-1 text-center"
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      >
        {tab === 'day' &&
          WEEKDAYS.map((w) => (
            <div
              key={w}
              className={cn('pb-1 text-muted-foreground uppercase', phone ? 'text-sm' : 'text-xs')}
            >
              {w}
            </div>
          ))}
        {cells.map((cell) => {
          const selected = cell.token === value;
          return (
            <Button
              key={cell.token}
              type="button"
              variant="ghost"
              aria-pressed={selected}
              aria-label={cell.hint ? `${cell.label} (${cell.hint})` : undefined}
              onClick={() => onPick(cell.token)}
              className={cn(
                'h-auto cursor-pointer flex-col gap-0 font-normal',
                tab === 'day'
                  ? cn('rounded-full', phone ? 'aspect-square text-lg' : 'h-8 text-sm')
                  : cn('rounded-lg', phone ? 'py-4 text-lg' : 'py-2 text-sm'),
                cell.muted && 'text-muted-foreground',
                cell.token === now && !selected && 'font-semibold text-primary',
                selected && 'bg-primary text-primary-foreground hover:bg-primary/90',
              )}
            >
              {cell.label}
              {cell.hint && (
                <span
                  className={cn(
                    'text-xs',
                    selected ? 'text-primary-foreground/80' : 'text-muted-foreground',
                  )}
                >
                  {cell.hint}
                </span>
              )}
            </Button>
          );
        })}
      </div>

      {value && (
        <Button
          type="button"
          variant="ghost"
          size={phone ? 'default' : 'sm'}
          onClick={() => onPick(null)}
          className={cn('self-start text-muted-foreground', phone && 'text-base')}
        >
          Clear
        </Button>
      )}
    </div>
  );
}
