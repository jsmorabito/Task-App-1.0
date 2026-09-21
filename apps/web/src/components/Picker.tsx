import { useState, type ReactNode } from 'react';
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
 * closes it and calls `onChange`. Picking the current value is a no-op.
 */
export function Picker<V extends string | number>({
  value,
  options,
  onChange,
  placeholder = 'Search…',
  align = 'start',
  open: openProp,
  onOpenChange,
  children,
}: {
  value: V;
  options: PickerOption<V>[];
  onChange: (value: V) => void;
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

/** A `Picker` whose trigger is a full-width button showing the current option, for forms. */
export function PickerField<V extends string | number>({
  value,
  options,
  fallback,
  onChange,
  placeholder,
  open,
  onOpenChange,
  disabled,
}: {
  value: V;
  options: PickerOption<V>[];
  /** Shown while `options` is empty or doesn't contain `value` yet (e.g. still loading). */
  fallback?: PickerOption<V>;
  onChange: (value: V) => void;
  placeholder?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  disabled?: boolean;
}) {
  const selected = options.find((o) => o.value === value) ?? fallback;
  return (
    <Picker
      value={value}
      options={options}
      onChange={onChange}
      placeholder={placeholder}
      open={open}
      onOpenChange={onOpenChange}
    >
      <Button
        type="button"
        variant="outline"
        disabled={disabled}
        className="w-full justify-start font-normal"
      >
        {selected?.icon}
        <span className="truncate">{selected?.label}</span>
      </Button>
    </Picker>
  );
}
