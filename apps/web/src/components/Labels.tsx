import { useQuery } from '@tanstack/react-query';
import { cn } from 'cn';
import { Check, Plus, Tag } from 'lucide-react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { useLayoutEffect, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useTRPC } from '../lib/trpc';
import { useIsPhone } from '../lib/useViewport';
import { Chip } from './Chip';
import { PhoneModal, PhoneModalSearch, phoneModalScrollProps } from './Picker';

// Label pickers by name: the server creates a name it hasn't seen (issue labels per team,
// initiative labels app-wide), so these edit a list of strings. The known labels are fetched only
// to offer them, with their colors.

/** Where the offered labels come from: a team's issue labels (its own and its ancestors'), or the
 * app-wide initiative labels. */
export type LabelScope = { teamId: string } | 'initiative';

/**
 * A label as the pickers show it. `color` is optional: a name typed but not yet saved has none.
 * Issue labels can be in a group (Linear's): a group is never applied, and its labels are
 * exclusive — picking one takes its siblings off.
 */
export type LabelLike = {
  id?: string;
  name: string;
  color?: string;
  isGroup?: boolean;
  parentId?: string | null;
  /** The group's name, filled in from the known labels for display. */
  group?: string;
};

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function useKnownLabels(scope: LabelScope | undefined) {
  const trpc = useTRPC();
  const teamId = scope && scope !== 'initiative' ? scope.teamId : '';
  const issueLabels = useQuery(
    trpc.label.list.queryOptions({ teamId }, { enabled: !!teamId, staleTime: 60_000 }),
  );
  const initiativeLabels = useQuery(
    trpc.initiative.labels.queryOptions(undefined, {
      enabled: scope === 'initiative',
      staleTime: 60_000,
    }),
  );
  const query = scope === 'initiative' ? initiativeLabels : issueLabels;
  return { labels: (query.data ?? []) as LabelLike[], refetch: query.refetch };
}

/** The known label `l` is, with its group's name. */
function describe(known: LabelLike[], l: LabelLike): LabelLike {
  const k = known.find((k) => same(k.name, l.name));
  const parentId = l.parentId ?? k?.parentId;
  return {
    ...k,
    name: l.name,
    color: l.color ?? k?.color,
    parentId,
    group: parentId ? known.find((g) => g.id === parentId && g.isGroup)?.name : undefined,
  };
}

/** `labels` with each one's color (and group) filled in from the known labels (a form holds only
 * names). */
function useColored(scope: LabelScope | undefined, labels: LabelLike[]): LabelLike[] {
  const known = useKnownLabels(scope).labels;
  return labels.map((l) => describe(known, l));
}

/** A label's name, after its group's dimmed (`Type › Bug`), like Linear's grouped label pills. */
export function LabelName({ label }: { label: LabelLike }) {
  return (
    <span className="min-w-0 flex-1 truncate text-left">
      {label.group && <span className="text-muted-foreground">{label.group} › </span>}
      {label.name}
    </span>
  );
}

/** The label's color as a dot. Its color is data (the label's), so it is an inline style. */
export function LabelDot({ color, className }: { color?: string; className?: string }) {
  return (
    <span
      aria-hidden
      style={color ? { backgroundColor: color } : undefined}
      className={cn('size-2.5 shrink-0 rounded-full', !color && 'bg-muted-foreground', className)}
    />
  );
}

/** Up to three overlapping dots, like Linear's collapsed label chip. */
function LabelDots({ labels }: { labels: LabelLike[] }) {
  return (
    <span className="flex shrink-0 -space-x-1">
      {labels.slice(0, 3).map((l) => (
        <LabelDot key={l.name} color={l.color} className="ring-2 ring-background" />
      ))}
    </span>
  );
}

/**
 * Linear's label picker: a searchable list of the known labels with a check on each applied one.
 * Picking toggles a label and keeps the list open (labels are a set, not one value); a query that
 * names no label offers to create it. The labels applied when it opened are listed first, and the
 * order holds while it is open, so a row never moves under the pointer. On phones it is a
 * `PhoneModal`, like the other pickers.
 */
export function LabelPicker({
  scope,
  labels,
  onChange,
  align = 'start',
  open: openProp,
  onOpenChange,
  children,
}: {
  scope?: LabelScope;
  labels: LabelLike[];
  onChange: (names: string[]) => void;
  align?: 'start' | 'center' | 'end';
  /** Controlled mode, so a keyboard shortcut (L) can open it. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** The trigger; forwards its props and ref to a DOM node (see `Picker`). */
  children: ReactNode;
}) {
  const [innerOpen, setOpen] = useState(false);
  const open = openProp ?? innerOpen;
  const [query, setQuery] = useState('');
  // The names applied as of opening: they sort first until it closes.
  const [pinned, setPinned] = useState<string[]>([]);
  const known = useKnownLabels(scope);
  const phone = useIsPhone();

  const changeOpen = (next: boolean) => {
    setOpen(next);
    onOpenChange?.(next);
  };
  // On each opening, by click or by `open` (a shortcut): pin the applied labels, start a clean
  // search, and pick up names created from here since the last fetch.
  useLayoutEffect(() => {
    if (!open) return;
    setPinned(labels.map((l) => l.name));
    setQuery('');
    if (scope) void known.refetch();
    // Only on opening: the applied labels change as they are toggled, and must not re-pin.
  }, [open]);

  const names = labels.map((l) => l.name);
  const has = (name: string) => names.some((n) => same(n, name));
  const groups = known.labels
    .filter((l) => l.isGroup)
    .toSorted((a, b) => a.name.localeCompare(b.name));
  // Every known label plus any applied one the list doesn't have (typed, not saved yet). Groups are
  // headings, not options.
  const all: LabelLike[] = [
    ...known.labels.filter((l) => !l.isGroup),
    ...labels.filter((l) => !known.labels.some((k) => same(k.name, l.name))),
  ].map((l) => {
    const d = describe(known.labels, l);
    return { ...d, color: d.color ?? labels.find((a) => same(a.name, l.name))?.color };
  });
  // Picking a grouped label takes its siblings off: a group's labels are exclusive.
  const toggle = (name: string) => {
    if (has(name)) return onChange(names.filter((n) => !same(n, name)));
    const parentId = all.find((l) => same(l.name, name))?.parentId;
    const sibling = (n: string) =>
      !!parentId && all.some((l) => same(l.name, n) && l.parentId === parentId);
    onChange([...names.filter((n) => !sibling(n)), name]);
  };
  const isPinned = (l: LabelLike) => pinned.some((n) => same(n, l.name));
  const top = all.filter(isPinned);
  const unpinned = all.filter((l) => !isPinned(l)).toSorted((a, b) => a.name.localeCompare(b.name));
  // A label whose group isn't offered (another team's) is listed ungrouped.
  const inGroup = (l: LabelLike) => !!l.group;
  const rest = unpinned.filter((l) => !inGroup(l));
  const grouped = groups
    .map((g) => ({ group: g, labels: unpinned.filter((l) => l.parentId === g.id) }))
    .filter((g) => g.labels.length > 0);

  const typed = query.trim();
  const canCreate = !!typed && !all.some((l) => same(l.name, typed));
  const create = () => {
    if (!canCreate) return;
    onChange([...names, typed]);
    setQuery('');
  };

  if (phone) {
    const match = (l: LabelLike) =>
      `${l.group ?? ''} ${l.name}`.toLowerCase().includes(typed.toLowerCase());
    const shownTop = top.filter(match);
    const shownRest = rest.filter(match);
    const shownGroups = grouped
      .map((g) => ({ ...g, labels: g.labels.filter(match) }))
      .filter((g) => g.labels.length > 0);
    const row = (l: LabelLike, showGroup = true) => {
      const checked = has(l.name);
      return (
        <Button
          key={l.name}
          type="button"
          variant="ghost"
          role="option"
          aria-selected={checked}
          onClick={() => toggle(l.name)}
          className="h-12 w-full justify-start gap-4 rounded-xl px-3 text-lg font-normal [&_svg:not([class*='size-'])]:size-5"
        >
          <LabelDot color={l.color} className="size-3" />
          <LabelName label={showGroup ? l : { ...l, group: undefined }} />
          {checked && <Check className="text-muted-foreground" />}
        </Button>
      );
    };
    return (
      <DialogPrimitive.Root open={open} onOpenChange={changeOpen}>
        <DialogPrimitive.Trigger asChild>{children}</DialogPrimitive.Trigger>
        {open && (
          <PhoneModal title="Labels" anchor="top">
            <PhoneModalSearch
              value={query}
              onChange={setQuery}
              placeholder="Add labels…"
              // Return creates the typed label, or toggles the one match.
              onEnter={() => {
                if (canCreate) return create();
                const only = [...shownTop, ...shownRest, ...shownGroups.flatMap((g) => g.labels)];
                if (only.length === 1) {
                  toggle(only[0]!.name);
                  setQuery('');
                }
              }}
            />
            <div
              role="listbox"
              aria-label="Labels"
              aria-multiselectable
              onTouchMove={phoneModalScrollProps.onTouchMove}
              className={cn(phoneModalScrollProps.className, 'px-2 pt-2 pb-2')}
            >
              {shownTop.map((l) => row(l))}
              {shownTop.length > 0 && shownRest.length + shownGroups.length > 0 && (
                <div role="separator" className="-mx-2 my-1 h-px bg-border" />
              )}
              {shownRest.map((l) => row(l))}
              {shownGroups.map(({ group, labels: inside }) => (
                <div key={group.name} role="group" aria-label={group.name}>
                  <p className="px-3 pt-3 pb-1 text-sm text-muted-foreground">{group.name}</p>
                  {inside.map((l) => row(l, false))}
                </div>
              ))}
              {canCreate && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={create}
                  className="h-12 w-full justify-start gap-4 rounded-xl px-3 text-lg font-normal [&_svg:not([class*='size-'])]:size-5"
                >
                  <Plus className="text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate text-left">Create label “{typed}”</span>
                </Button>
              )}
              {!canCreate && !shownTop.length && !shownRest.length && !shownGroups.length && (
                <p className="px-3 py-3 text-lg text-muted-foreground">
                  Type a name to create a label.
                </p>
              )}
            </div>
          </PhoneModal>
        )}
      </DialogPrimitive.Root>
    );
  }

  const item = (l: LabelLike, showGroup = true) => (
    <CommandItem
      key={l.name}
      value={`label:${l.name}`}
      keywords={[l.group ?? '', l.name]}
      data-checked={has(l.name)}
      onSelect={() => toggle(l.name)}
    >
      <LabelDot color={l.color} className="size-2" />
      <LabelName label={showGroup ? l : { ...l, group: undefined }} />
    </CommandItem>
  );
  return (
    <Popover open={open} onOpenChange={changeOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align={align} className="w-60 gap-0 p-0">
        <Command
          loop
          className="rounded-lg!"
          // Plain substring match, like `Picker`; the create row always matches what was typed.
          filter={(value, search, keywords = []) =>
            value === 'create' ||
            keywords.join(' ').toLowerCase().includes(search.trim().toLowerCase())
              ? 1
              : 0
          }
        >
          <CommandInput value={query} onValueChange={setQuery} placeholder="Add labels…" />
          <CommandList>
            {top.length > 0 && <CommandGroup>{top.map((l) => item(l))}</CommandGroup>}
            {top.length > 0 && rest.length + grouped.length > 0 && <CommandSeparator />}
            {rest.length > 0 && <CommandGroup>{rest.map((l) => item(l))}</CommandGroup>}
            {grouped.map(({ group, labels: inside }) => (
              <CommandGroup key={group.name} heading={group.name}>
                {inside.map((l) => item(l, false))}
              </CommandGroup>
            ))}
            {canCreate && (
              <CommandGroup forceMount>
                <CommandItem value="create" onSelect={create}>
                  <Plus className="text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate">Create label “{typed}”</span>
                </CommandItem>
              </CommandGroup>
            )}
            {!canCreate && !all.length && (
              <p className="py-6 text-center text-sm text-muted-foreground">
                Type a name to create a label.
              </p>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/** Phone: a chip with the labels' dots and the one name (or "3 labels"); tap for the picker. */
export function LabelsChip({
  scope,
  labels: given,
  onChange,
  variant = 'secondary',
  className,
}: {
  scope?: LabelScope;
  labels: LabelLike[];
  onChange: (names: string[]) => void;
  variant?: 'secondary' | 'outline';
  className?: string;
}) {
  const labels = useColored(scope, given);
  return (
    <LabelPicker scope={scope} labels={labels} onChange={onChange}>
      <Chip variant={variant} empty={!labels.length} className={cn('max-w-full', className)}>
        {labels.length ? <LabelDots labels={labels} /> : <Tag />}
        <span className="truncate">
          {labels.length === 0
            ? 'Labels'
            : labels.length === 1
              ? labels[0]!.name
              : `${labels.length} labels`}
        </span>
      </Chip>
    </LabelPicker>
  );
}

/**
 * Desktop: the labels as pills with their dots, and a button that opens the picker, like Linear's
 * issue sidebar. `variant="field"` is one full-width outlined button instead, for a form's grid.
 */
export function LabelsField({
  scope,
  labels: given,
  onChange,
  variant = 'inline',
  open,
  onOpenChange,
}: {
  scope?: LabelScope;
  labels: LabelLike[];
  onChange: (names: string[]) => void;
  variant?: 'inline' | 'field';
  /** Controls the add ("+") picker, so a shortcut (L) can open it. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const labels = useColored(scope, given);
  // While a picker opened from a pill is open, the pills hold still: unchecking that pill's label
  // would otherwise unmount the pill, and its open picker with it.
  const [frozen, setFrozen] = useState<LabelLike[] | null>(null);
  if (variant === 'field') {
    return (
      <LabelPicker scope={scope} labels={labels} onChange={onChange}>
        <Button
          type="button"
          variant="outline"
          className={cn(
            'w-full justify-start font-normal',
            !labels.length && 'text-muted-foreground',
          )}
        >
          {labels.length ? <LabelDots labels={labels} /> : <Tag />}
          <span className="truncate">
            {labels.length ? labels.map((l) => l.name).join(', ') : 'Labels'}
          </span>
        </Button>
      </LabelPicker>
    );
  }
  return (
    <div className="flex flex-wrap gap-1.5">
      {(frozen ?? labels).map((l) => (
        <LabelPicker
          key={l.name}
          scope={scope}
          labels={labels}
          onChange={onChange}
          onOpenChange={(open) => setFrozen(open ? labels : null)}
        >
          <Button
            type="button"
            variant="outline"
            size="xs"
            className="max-w-full rounded-full px-2 font-normal"
          >
            <LabelDot color={l.color} className="size-2" />
            <LabelName label={l} />
          </Button>
        </LabelPicker>
      ))}
      <LabelPicker
        scope={scope}
        labels={labels}
        onChange={onChange}
        open={open}
        onOpenChange={onOpenChange}
      >
        <Button
          type="button"
          variant="ghost"
          size={labels.length ? 'icon-xs' : 'xs'}
          aria-label="Add label"
          className={cn('text-muted-foreground', labels.length ? 'rounded-full' : 'px-1.5')}
        >
          {labels.length ? (
            <Plus />
          ) : (
            <>
              <Tag /> Add label
            </>
          )}
        </Button>
      </LabelPicker>
    </div>
  );
}
