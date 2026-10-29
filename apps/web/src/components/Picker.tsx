import { cn } from 'cn';
import { Check, Search, X } from 'lucide-react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { useState, type ComponentProps, type KeyboardEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { Input } from '@/components/ui/input';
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
  /** Nesting level, for a tree like the team hierarchy: indents the option's row (not the trigger). */
  indent?: number;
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
  searchable = false,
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
  /**
   * Give the phone modal a search field, for lists that can grow (projects, teams). The desktop
   * popover always has one; short fixed lists (status, priority) are quicker to tap without.
   */
  searchable?: boolean;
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
            placeholder={searchable ? placeholder : undefined}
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
          <CommandList className="max-h-[min(26rem,60vh)]">
            <CommandEmpty className="text-muted-foreground">No results.</CommandEmpty>
            <CommandGroup>
              {options.map((option) => (
                <CommandItem
                  key={option.value}
                  value={`option:${option.value}`}
                  keywords={[option.label, ...(option.keywords ?? [])]}
                  data-checked={option.value === value}
                  style={option.indent ? { paddingLeft: 8 + option.indent * 12 } : undefined}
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

const matches = (option: { label: string; keywords?: string[] }, query: string) =>
  [option.label, ...(option.keywords ?? [])]
    .join(' ')
    .toLowerCase()
    .includes(query.trim().toLowerCase());

/**
 * The phone modal card, after Linear's iOS app: a rounded card in the visible part of the screen
 * (clear of the notch, the home indicator and an open keyboard), with a heading and a close
 * button. Render it inside a `Dialog.Root`. `anchor="top"` pins it under the status bar instead of
 * centering it, for content whose height changes while it is open (a filtered list), so only its
 * bottom edge moves.
 */
export function PhoneModal({
  title,
  anchor = 'center',
  children,
}: {
  title: string;
  anchor?: 'center' | 'top';
  children: ReactNode;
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
        // Placed in the visual viewport between the safe areas, so it stays clear of the notch,
        // the home indicator and an open keyboard.
        style={{
          top:
            anchor === 'top'
              ? `calc(${viewport.top}px + env(safe-area-inset-top) + 1rem)`
              : `calc(${viewport.top}px + (${viewport.height}px + env(safe-area-inset-top) - env(safe-area-inset-bottom)) / 2)`,
          maxHeight: `calc(${viewport.height}px - env(safe-area-inset-top) - env(safe-area-inset-bottom) - 2rem)`,
        }}
        className={cn(
          'fixed inset-x-4 z-50 flex flex-col overflow-hidden rounded-3xl border border-border bg-popover text-popover-foreground shadow-lg duration-150 outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95',
          anchor === 'center' && '-translate-y-1/2',
        )}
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
        {children}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

/**
 * Close the on-screen keyboard (blur the focused text field). While it is up, iOS lets the page pan
 * under a fixed card, and a drag in the card's list can move the page instead of the list.
 */
function dismissKeyboard() {
  const field = document.activeElement;
  if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) field.blur();
}

/**
 * Props for the scrolling part of a `PhoneModal` (a picker's list, the icon grid): a drag closes
 * the keyboard first, like an iOS list (`keyboardDismissMode = .onDrag`), so the gesture scrolls
 * the list and the card gets its full height back; and scrolling never chains to the page at the
 * list's ends.
 */
export const phoneModalScrollProps = {
  className: 'min-h-0 overflow-y-auto overscroll-contain',
  onTouchMove: dismissKeyboard,
};

/**
 * The search-to-filter field of a `PhoneModal`, a pill like Linear's. It takes focus when the modal
 * opens, as Linear's does; the modal is sized to the visual viewport, so the keyboard shortens it
 * rather than covering it. Enter calls `onEnter` (pick the first match).
 */
export function PhoneModalSearch({
  value,
  onChange,
  placeholder,
  onEnter,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  onEnter?: () => void;
}) {
  return (
    <div className="relative mx-3 mt-3 shrink-0">
      <Search
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        autoFocus
        enterKeyHint="go"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
          if (e.key === 'Enter' && onEnter) {
            e.preventDefault();
            onEnter();
          }
        }}
        placeholder={placeholder}
        aria-label={placeholder}
        className="h-12 rounded-full border-0 bg-muted pl-12 text-lg focus-visible:ring-0 desk:text-lg dark:bg-muted"
      />
    </div>
  );
}

/**
 * The phone version of the list: a `PhoneModal` with large tap targets. With a `placeholder` it
 * has a search field that filters the list (see `Picker`'s `searchable`); without one, none, so
 * the keyboard never covers a short list.
 */
function PickerModal<V extends string | number>({
  title,
  value,
  options,
  placeholder,
  onSelect,
}: {
  title: string;
  value: V;
  options: PickerOption<V>[];
  placeholder?: string;
  onSelect: (value: V) => void;
}) {
  const [query, setQuery] = useState('');
  const shown = query ? options.filter((o) => matches(o, query)) : options;
  return (
    <PhoneModal title={title} anchor={placeholder ? 'top' : 'center'}>
      {placeholder && (
        <PhoneModalSearch
          value={query}
          onChange={setQuery}
          placeholder={placeholder}
          onEnter={() => shown[0] && onSelect(shown[0].value)}
        />
      )}
      <div
        role="listbox"
        aria-label={title}
        onTouchMove={phoneModalScrollProps.onTouchMove}
        className={cn(phoneModalScrollProps.className, 'px-2 pt-1 pb-2')}
      >
        {shown.map((option) => {
          const selected = option.value === value;
          return (
            <Button
              key={option.value}
              type="button"
              variant="ghost"
              role="option"
              aria-selected={selected}
              onClick={() => onSelect(option.value)}
              style={option.indent ? { paddingLeft: 12 + option.indent * 20 } : undefined}
              className="h-12 w-full justify-start gap-3 rounded-xl px-3 text-lg font-normal [&_svg:not([class*='size-'])]:size-5"
            >
              {option.icon}
              <span className="min-w-0 flex-1 truncate text-left">{option.label}</span>
              {selected && <Check />}
            </Button>
          );
        })}
        {shown.length === 0 && (
          <p className="px-3 py-3 text-lg text-muted-foreground">No results.</p>
        )}
      </div>
    </PhoneModal>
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
  searchable,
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
  /** See `Picker`. */
  searchable?: boolean;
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
      searchable={searchable}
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
