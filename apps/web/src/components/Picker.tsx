import { Check, X } from 'lucide-react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { useState, type ComponentProps, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useIsPhone, useVisualViewport } from '../lib/useViewport';
import { Chip } from './Chip';

export type PickerOption<V extends string | number> = {
  value: V;
  label: string;
  icon?: ReactNode;
  /** Extra words the search matches besides the label. */
  keywords?: string[];
};

// cmdk's default filter is fuzzy ("sett" matches half the list); these lists are short, so match
// the query as plain text against the label and keywords instead. `value` is only an identity.
const filter = (_value: string, search: string, keywords: string[] = []) =>
  keywords.join(' ').toLowerCase().includes(search.trim().toLowerCase()) ? 1 : 0;

/**
 * Linear-style picker: click the trigger (`children`) to get a searchable list; picking an option
 * closes it and calls `onChange`. Picking the current value is a no-op. On phones the list opens
 * as a modal card instead of a popover (`PickerModal`), like Linear's iOS app.
 */
export function Picker<V extends string | number>({
  value,
  options,
  onChange,
  title,
  placeholder = 'Search…',
  align = 'start',
  open: openProp,
  onOpenChange,
  children,
}: {
  value: V;
  options: PickerOption<V>[];
  onChange: (value: V) => void;
  /** The phone modal's heading, e.g. "Status". */
  title?: string;
  placeholder?: string;
  align?: 'start' | 'center' | 'end';
  /** Controlled mode, so something else (a keyboard shortcut) can open it. Leave out to let it manage itself. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /**
   * The trigger: a single element that forwards its props and ref to a DOM node (`Button` does).
   * `PopoverTrigger asChild` injects the click handler and aria attributes into it.
   */
  children: ReactNode;
}) {
  const [innerOpen, setInnerOpen] = useState(false);
  const open = openProp ?? innerOpen;
  const changeOpen = (next: boolean) => {
    setInnerOpen(next);
    onOpenChange?.(next);
  };
  const phone = useIsPhone();

  if (phone) {
    return (
      <DialogPrimitive.Root open={open} onOpenChange={changeOpen}>
        <DialogPrimitive.Trigger asChild>{children}</DialogPrimitive.Trigger>
        {open && (
          <PickerModal
            title={title ?? 'Select'}
            value={value}
            options={options}
            onSelect={(next) => {
              changeOpen(false);
              if (next !== value) onChange(next);
            }}
          />
        )}
      </DialogPrimitive.Root>
    );
  }

  return (
    <Popover open={open} onOpenChange={changeOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align={align} className="w-56 gap-0 p-0">
        <Command filter={filter} loop className="rounded-lg!">
          <CommandInput placeholder={placeholder} />
          <CommandList>
            <CommandEmpty className="text-muted-foreground">No results.</CommandEmpty>
            <CommandGroup>
              {options.map((option) => (
                <CommandItem
                  key={option.value}
                  value={`option:${option.value}`}
                  keywords={[option.label, ...(option.keywords ?? [])]}
                  data-checked={option.value === value}
                  onSelect={() => {
                    changeOpen(false);
                    if (option.value !== value) onChange(option.value);
                  }}
                >
                  {option.icon}
                  <span className="min-w-0 flex-1 truncate">{option.label}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/**
 * The phone version of the list: a rounded card centered in the visible part of the screen, with a
 * heading, a close button and large tap targets. No search field — focusing one would bring up the
 * keyboard and cover half the list; these lists are short enough to scroll.
 */
function PickerModal<V extends string | number>({
  title,
  value,
  options,
  onSelect,
}: {
  title: string;
  value: V;
  options: PickerOption<V>[];
  onSelect: (value: V) => void;
}) {
  // Only mounted while open, so the list rows don't each hold visual-viewport listeners.
  const viewport = useVisualViewport();
  return (
    <DialogPrimitive.Portal>
      {/* Page-colored and blurred rather than the dark scrim, like Linear: iOS paints the status
          bar itself, and a dimmed page under an undimmed status bar looks broken. */}
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-background/70 backdrop-blur-sm duration-150 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
      <DialogPrimitive.Content
        aria-describedby={undefined}
        // Centered in the visual viewport between the safe areas, so it stays clear of the
        // notch, the home indicator and an open keyboard.
        style={{
          top: `calc(${viewport.top}px + (${viewport.height}px + env(safe-area-inset-top) - env(safe-area-inset-bottom)) / 2)`,
          maxHeight: `calc(${viewport.height}px - env(safe-area-inset-top) - env(safe-area-inset-bottom) - 2rem)`,
        }}
        className="fixed inset-x-4 z-50 flex -translate-y-1/2 flex-col overflow-hidden rounded-3xl border border-border bg-popover text-popover-foreground shadow-lg duration-150 outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95"
      >
        <header className="flex shrink-0 items-center gap-2 pt-3 pr-3 pl-5">
          <DialogPrimitive.Title className="min-w-0 flex-1 truncate text-lg font-semibold">
            {title}
          </DialogPrimitive.Title>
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
        </header>
        <div role="listbox" aria-label={title} className="min-h-0 overflow-y-auto px-2 pt-1 pb-2">
          {options.map((option) => {
            const selected = option.value === value;
            return (
              <Button
                key={option.value}
                type="button"
                variant="ghost"
                role="option"
                aria-selected={selected}
                onClick={() => onSelect(option.value)}
                className="h-12 w-full justify-start gap-3 rounded-xl px-3 text-lg font-normal [&_svg:not([class*='size-'])]:size-5"
              >
                {option.icon}
                <span className="min-w-0 flex-1 truncate text-left">{option.label}</span>
                {selected && <Check />}
              </Button>
            );
          })}
        </div>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

// Rest props are forwarded because `Picker` clones its trigger via `PopoverTrigger asChild`: the
// open/close handlers and aria attributes arrive here and must reach the button. They land as
// ordinary props on `Button` (this component doesn't itself use `asChild`), so `TooltipTrigger`'s
// own `asChild` clone — one layer further in — composes cleanly with them: Radix merges the two
// sets of injected handlers (hover/focus for the tooltip, click/aria-expanded for the popover)
// rather than one clobbering the other.
function IconTrigger({
  label,
  shortcut,
  children,
  ...props
}: { label: string; shortcut?: string; children: ReactNode } & ComponentProps<typeof Button>) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button type="button" variant="ghost" size="icon-sm" aria-label={label} {...props}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{shortcut ? `${label} (${shortcut})` : label}</TooltipContent>
    </Tooltip>
  );
}

/**
 * A `Picker` with its trigger built in, showing the current option.
 * - `field` (default): a full-width button with icon and label, for forms.
 * - `icon`: just the icon, for dense rows. `label` names it for assistive tech and the tooltip
 *   ("Status: Todo"); `shortcut` is appended to the tooltip.
 * - `chip`: a pill with icon and label, for the phone issue page. An unset value (`''` or `0`)
 *   shows `label` ("Priority") dimmed instead of "No priority", like Linear's iOS app.
 */
export function PickerField<V extends string | number>({
  value,
  options,
  fallback,
  onChange,
  placeholder,
  open,
  onOpenChange,
  disabled,
  variant = 'field',
  label,
  shortcut,
}: {
  value: V;
  options: PickerOption<V>[];
  /** Shown while `options` is empty or doesn't contain `value` (loading, or gone). */
  fallback?: PickerOption<V>;
  onChange: (value: V) => void;
  placeholder?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  disabled?: boolean;
  variant?: 'field' | 'icon' | 'chip';
  label?: string;
  shortcut?: string;
}) {
  const selected = options.find((o) => o.value === value) ?? fallback;
  return (
    <Picker
      value={value}
      options={options}
      onChange={onChange}
      title={label}
      placeholder={placeholder}
      open={open}
      onOpenChange={onOpenChange}
    >
      {variant === 'chip' ? (
        <Chip variant="secondary" empty={!value} disabled={disabled} className="max-w-full">
          {selected?.icon}
          <span className="truncate">{value || !label ? selected?.label : label}</span>
        </Chip>
      ) : variant === 'icon' ? (
        <IconTrigger
          label={label ? `${label}: ${selected?.label ?? ''}` : (selected?.label ?? '')}
          shortcut={shortcut}
          disabled={disabled}
        >
          {selected?.icon}
        </IconTrigger>
      ) : (
        <Button
          type="button"
          variant="outline"
          disabled={disabled}
          className="w-full justify-start font-normal"
        >
          {selected?.icon}
          <span className="truncate">{selected?.label}</span>
        </Button>
      )}
    </Picker>
  );
}
