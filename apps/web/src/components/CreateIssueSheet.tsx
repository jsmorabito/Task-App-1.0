import { cn } from 'cn';
import { ArrowUp, Box, CalendarDays, Sparkles, Tag, X } from 'lucide-react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { useEffect, useRef, type ComponentProps, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { formatMonthDay } from '../lib/dates';
import type { StateType } from '../lib/meta';
import { useVisualViewport } from '../lib/useViewport';
import { MilestoneIcon, PriorityIcon, StatusIcon } from './Icons';
import { InlineInput, InlineTextarea } from './InlineField';
import { Picker, type PickerOption } from './Picker';

type Field<T> = { value: T; onChange: (value: T) => void };

export type SheetFields = {
  title: Field<string>;
  description: Field<string>;
  team: Field<string> & { options: PickerOption<string>[] };
  status: Field<string> & {
    options: (PickerOption<string> & { type: StateType })[];
  };
  priority: Field<number> & { options: PickerOption<number>[] };
  dueDate: Field<string>;
  labels: Field<string>;
  project: Field<string> & { options: PickerOption<string>[] };
  milestone: Field<string> & { options: PickerOption<string>[] };
};

/**
 * The phone version of `CreateIssueDialog`, after Linear's iOS app: a full-height sheet with a
 * close button, the team and a send button on top, a big title and description, and the
 * properties as a scrolling row of chips pinned just above the on-screen keyboard.
 */
export function CreateIssueSheet({
  fields: f,
  canSubmit,
  pending,
  error,
  onSubmit,
  onFill,
  filling,
  onClose,
}: {
  fields: SheetFields;
  canSubmit: boolean;
  pending: boolean;
  error?: string;
  onSubmit: (e?: FormEvent) => void;
  onFill: () => void;
  filling: boolean;
  onClose: () => void;
}) {
  const viewport = useVisualViewport();
  const descriptionRef = useRef<HTMLTextAreaElement>(null);

  // iOS paints what lies beyond the page (behind the keyboard, which scrolls the page up, and
  // past the bottom of a Home Screen app) in the root element's background, not with anything the
  // page draws there. While the sheet is up, make that the sheet's color so it runs on under the
  // keyboard like Linear's.
  useEffect(() => {
    const root = document.documentElement;
    const previous = root.style.backgroundColor;
    root.style.backgroundColor = 'var(--popover)';
    return () => {
      root.style.backgroundColor = previous;
    };
  }, []);

  const team = f.team.options.find((o) => o.value === f.team.value);
  const status = f.status.options.find((o) => o.value === f.status.value);
  const project = f.project.options.find((o) => o.value === f.project.value);
  const milestone = f.milestone.options.find((o) => o.value === f.milestone.value);
  const priority = f.priority.options.find((o) => o.value === f.priority.value);

  return (
    <DialogPrimitive.Root open onOpenChange={(open) => !open && onClose()}>
      <DialogPrimitive.Portal>
        {/* Opaque, in the page background, not the usual dimming scrim: a Home Screen app's
            status bar is painted by iOS in the page background, fixed at launch, and can't be
            dimmed, so the sheet sits on that same color. */}
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-background duration-150 data-open:animate-in data-open:fade-in-0" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          // Sized to the visual viewport, so it ends at the top of the keyboard (iOS leaves the
          // layout viewport, and with it `bottom: 0`, behind the keyboard); the root background
          // (above) carries its color on under the keyboard.
          style={{
            top: `calc(${viewport.top}px + env(safe-area-inset-top) + 0.5rem)`,
            height: `calc(${viewport.height}px - env(safe-area-inset-top) - 0.5rem)`,
          }}
          className="fixed inset-x-0 z-50 flex flex-col overflow-hidden rounded-t-3xl border-x border-t border-border bg-popover text-popover-foreground duration-200 outline-none data-open:animate-in data-open:slide-in-from-bottom"
        >
          <DialogPrimitive.Title className="sr-only">Create issue</DialogPrimitive.Title>
          <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
            <header className="flex items-center gap-2 px-4 pt-4 pb-2">
              <DialogPrimitive.Close asChild>
                <Button
                  type="button"
                  variant="secondary"
                  size="icon"
                  aria-label="Close"
                  className="size-10 rounded-full [&_svg:not([class*='size-'])]:size-5"
                >
                  <X />
                </Button>
              </DialogPrimitive.Close>
              <div className="flex min-w-0 flex-1 justify-center">
                {team && (
                  <Picker
                    value={f.team.value}
                    options={f.team.options}
                    onChange={f.team.onChange}
                    placeholder="Choose team…"
                    align="center"
                  >
                    <Button
                      type="button"
                      variant="secondary"
                      className="h-10 max-w-full rounded-full px-4 text-base font-medium"
                    >
                      {team.icon}
                      <span className="truncate">{team.label}</span>
                    </Button>
                  </Picker>
                )}
              </div>
              <Button
                type="submit"
                size="icon"
                disabled={!canSubmit || pending}
                aria-label={pending ? 'Creating…' : 'Create issue'}
                className="size-10 rounded-full [&_svg:not([class*='size-'])]:size-5"
              >
                <ArrowUp />
              </Button>
            </header>

            <div className="flex min-h-0 flex-1 flex-col px-5 pt-2">
              <InlineInput
                autoFocus
                value={f.title.value}
                onChange={(e) => f.title.onChange(e.target.value)}
                placeholder="Issue title"
                enterKeyHint="next"
                // Return moves on to the description, like Linear; the send button creates.
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
                  e.preventDefault();
                  descriptionRef.current?.focus();
                }}
                className="text-2xl font-semibold md:text-2xl"
              />
              <InlineTextarea
                ref={descriptionRef}
                value={f.description.value}
                onChange={(e) => f.description.onChange(e.target.value)}
                placeholder="Description…"
                // Fills the sheet, so a tap anywhere below the title lands in it.
                className="mt-2 min-h-0 flex-1 resize-none text-base md:text-base"
              />
            </div>

            {error && <p className="px-5 pb-2 text-sm text-destructive">{error}</p>}

            <div
              className={cn(
                'flex shrink-0 gap-2 overflow-x-auto px-4 pt-2 pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
                // With the keyboard down, clear the home indicator.
                !viewport.keyboardOpen && 'pb-[max(0.75rem,env(safe-area-inset-bottom))]',
              )}
            >
              {status && (
                <Picker
                  value={f.status.value}
                  options={f.status.options}
                  onChange={f.status.onChange}
                  placeholder="Change status…"
                >
                  <Chip>
                    <StatusIcon type={status.type} /> {status.label}
                  </Chip>
                </Picker>
              )}
              <Picker
                value={f.priority.value}
                options={f.priority.options}
                onChange={f.priority.onChange}
                placeholder="Set priority…"
              >
                <Chip empty={!f.priority.value}>
                  <PriorityIcon priority={f.priority.value} />
                  {f.priority.value ? priority?.label : 'Priority'}
                </Chip>
              </Picker>
              <DateChip value={f.dueDate.value} onChange={f.dueDate.onChange} />
              <LabelsChip value={f.labels.value} onChange={f.labels.onChange} />
              <Picker
                value={f.project.value}
                options={f.project.options}
                onChange={f.project.onChange}
                placeholder="Set project…"
              >
                <Chip empty={!f.project.value}>
                  <Box /> {f.project.value ? (project?.label ?? 'Project') : 'Project'}
                </Chip>
              </Picker>
              {f.project.value && (
                <Picker
                  value={f.milestone.value}
                  options={f.milestone.options}
                  onChange={f.milestone.onChange}
                  placeholder="Set milestone…"
                >
                  <Chip empty={!f.milestone.value}>
                    <MilestoneIcon />
                    {f.milestone.value ? (milestone?.label ?? 'Milestone') : 'Milestone'}
                  </Chip>
                </Picker>
              )}
              <Chip
                empty
                onClick={onFill}
                disabled={!f.title.value.trim() || filling}
                aria-label="Fill the fields from the title using the local LLM"
              >
                <Sparkles /> {filling ? 'Thinking…' : 'Fill with AI'}
              </Chip>
            </div>
          </form>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** A pill-shaped property button. Forwards its props: `PopoverTrigger asChild` clones it. */
function Chip({
  empty,
  className,
  ...props
}: { empty?: boolean; children: ReactNode } & ComponentProps<typeof Button>) {
  return (
    <Button
      type="button"
      variant="outline"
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
 * The native date picker (a wheel on iOS) is the best one on a phone, so the chip is covered by a
 * transparent `<input type="date">` that takes the tap. Clearing is the picker's own "Reset".
 */
function DateChip({ value, onChange }: Field<string>) {
  return (
    <div className="relative shrink-0">
      <Chip empty={!value} tabIndex={-1} aria-hidden>
        <CalendarDays /> {value ? formatMonthDay(value) : 'Due date'}
      </Chip>
      <input
        type="date"
        aria-label="Due date"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="absolute inset-0 size-full cursor-pointer opacity-0"
      />
    </div>
  );
}

function LabelsChip({ value, onChange }: Field<string>) {
  const count = value
    .split(',')
    .map((l) => l.trim())
    .filter(Boolean).length;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Chip empty={!count} className="max-w-56">
          <Tag /> <span className="truncate">{count ? value : 'Labels'}</span>
        </Chip>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-1.5">
        <Input
          autoFocus
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Labels, comma separated"
          enterKeyHint="done"
        />
      </PopoverContent>
    </Popover>
  );
}
