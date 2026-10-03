import { ArrowUp, Box, Repeat, Sparkles, X } from 'lucide-react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { useRef, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { RecurrenceUnit, StateType } from '../lib/meta';
import { useActiveEditor } from '../lib/markdown/activeEditor';
import { useVisualViewport } from '../lib/useViewport';
import type { MarkdownEditorHandle } from '@/components/ui/markdown-editor';
import { Chip, DateChip, TimeChip } from './Chip';
import { FuzzyDateChip } from './FuzzyDateFields';
import { ISSUE_TARGET_RESOLUTIONS } from './FuzzyDatePicker';
import { MilestoneIcon, PriorityIcon, StatusIcon } from './Icons';
import { InlineInput, InlineMarkdownEditor } from './InlineField';
import { LabelsChip } from './Labels';
import { MarkdownToolbar } from './MarkdownToolbar';
import { Picker, PickerField, type PickerOption } from './Picker';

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
  dueTime: Field<string>;
  targetDate: Field<string | null>;
  labels: Field<string[]> & { teamId?: string };
  project: Field<string> & { options: PickerOption<string>[] };
  milestone: Field<string> & { options: PickerOption<string>[] };
  recurring: {
    enabled: boolean;
    onToggle: (enabled: boolean) => void;
    firstDueDate: Field<string>;
    intervalCount: Field<number>;
    intervalUnit: Field<RecurrenceUnit> & { options: PickerOption<RecurrenceUnit>[] };
  };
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
  const descriptionRef = useRef<MarkdownEditorHandle>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const editor = useActiveEditor();
  const formatting = editor && formRef.current?.contains(editor.view.dom) ? editor : null;

  const team = f.team.options.find((o) => o.value === f.team.value);
  const status = f.status.options.find((o) => o.value === f.status.value);
  const project = f.project.options.find((o) => o.value === f.project.value);
  const milestone = f.milestone.options.find((o) => o.value === f.milestone.value);
  const priority = f.priority.options.find((o) => o.value === f.priority.value);

  return (
    <DialogPrimitive.Root open onOpenChange={(open) => !open && onClose()}>
      <DialogPrimitive.Portal>
        {/* Opaque, in the page background, not the usual dimming scrim: iOS paints a Home Screen
            app's status bar and the area behind the keyboard itself, in the page background, and
            nothing the page does changes them, so the sheet floats as a card on that one color. */}
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-background duration-150 data-open:animate-in data-open:fade-in-0" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          // Sized to the visual viewport, so it ends just above the keyboard (iOS leaves the
          // layout viewport, and with it `bottom: 0`, behind the keyboard).
          style={{
            top: `calc(${viewport.top}px + env(safe-area-inset-top) + 0.5rem)`,
            height: viewport.keyboardOpen
              ? `calc(${viewport.height}px - env(safe-area-inset-top) - 1rem)`
              : `calc(${viewport.height}px - env(safe-area-inset-top) - 0.5rem - max(0.5rem, env(safe-area-inset-bottom)))`,
          }}
          className="fixed inset-x-2 z-50 flex flex-col overflow-hidden rounded-3xl border border-border bg-popover text-popover-foreground duration-200 outline-none data-open:animate-in data-open:slide-in-from-bottom"
        >
          <DialogPrimitive.Title className="sr-only">Create issue</DialogPrimitive.Title>
          <form ref={formRef} onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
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
                    title="Team"
                    placeholder="Choose team…"
                    searchable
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
                aria-label={
                  pending
                    ? 'Creating…'
                    : f.recurring.enabled
                      ? 'Create recurring issue'
                      : 'Create issue'
                }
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
              <InlineMarkdownEditor
                ref={descriptionRef}
                value={f.description.value}
                onChange={f.description.onChange}
                placeholder="Description…"
                toolbar="inline"
                // Fills the sheet, so a tap anywhere below the title lands in it.
                className="mt-2 min-h-0 flex-1 resize-none text-base md:text-base"
              />
            </div>

            {error && <p className="px-5 pb-2 text-sm text-destructive">{error}</p>}

            <div className="flex shrink-0 gap-2 overflow-x-auto px-4 pt-2 pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {status && (
                <Picker
                  value={f.status.value}
                  options={f.status.options}
                  onChange={f.status.onChange}
                  title="Status"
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
                title="Priority"
                placeholder="Set priority…"
              >
                <Chip empty={!f.priority.value}>
                  <PriorityIcon priority={f.priority.value} />
                  {f.priority.value ? priority?.label : 'Priority'}
                </Chip>
              </Picker>
              {!f.recurring.enabled && (
                <>
                  <DateChip value={f.dueDate.value} onChange={f.dueDate.onChange} />
                  {f.dueDate.value && (
                    <TimeChip value={f.dueTime.value} onChange={f.dueTime.onChange} />
                  )}
                  <FuzzyDateChip
                    label="Target date"
                    resolutions={ISSUE_TARGET_RESOLUTIONS}
                    value={f.targetDate.value}
                    onChange={f.targetDate.onChange}
                  />
                </>
              )}
              <RecurringChip recurring={f.recurring} />
              <LabelsChip
                variant="outline"
                scope={f.labels.teamId ? { teamId: f.labels.teamId } : undefined}
                labels={f.labels.value.map((name) => ({ name }))}
                onChange={f.labels.onChange}
                className="max-w-56"
              />
              <Picker
                value={f.project.value}
                options={f.project.options}
                onChange={f.project.onChange}
                title="Project"
                placeholder="Set project…"
                searchable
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
                  title="Milestone"
                  placeholder="Set milestone…"
                  searchable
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
            {/* Under the chips while the description is being typed, like Linear's. */}
            {formatting && <MarkdownToolbar editor={formatting} className="mx-3 mb-3 shrink-0" />}
          </form>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function RecurringChip({ recurring }: { recurring: SheetFields['recurring'] }) {
  const { enabled, onToggle, firstDueDate, intervalCount, intervalUnit } = recurring;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Chip empty={!enabled}>
          <Repeat /> {enabled ? `Every ${intervalCount.value} ${intervalUnit.value}` : 'Repeat'}
        </Chip>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-3">
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium">Recurring</span>
          <Button
            type="button"
            variant={enabled ? 'secondary' : 'outline'}
            size="sm"
            onClick={() => onToggle(!enabled)}
          >
            {enabled ? 'On' : 'Off'}
          </Button>
        </div>
        {enabled && (
          <div className="mt-3 flex flex-col gap-2">
            <label className="text-xs text-muted-foreground">
              First due
              <Input
                type="date"
                autoComplete="off"
                value={firstDueDate.value}
                onChange={(e) => firstDueDate.onChange(e.target.value)}
                className="mt-1"
              />
            </label>
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">Repeats every</span>
              <Input
                type="number"
                min={1}
                step={1}
                value={intervalCount.value}
                onChange={(e) =>
                  intervalCount.onChange(Math.max(1, Math.round(Number(e.target.value)) || 1))
                }
                className="w-16"
                aria-label="Interval"
              />
              <div className="w-24">
                <PickerField
                  value={intervalUnit.value}
                  options={intervalUnit.options}
                  onChange={intervalUnit.onChange}
                  label="Interval unit"
                />
              </div>
            </div>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
