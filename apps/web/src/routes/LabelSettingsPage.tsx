import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { cn } from 'cn';
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  FolderInput,
  FolderOutput,
  MoreHorizontal,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { InlineInput } from '../components/InlineField';
import { LabelDot } from '../components/Labels';
import { Loading } from '../components/Loading';
import { PhoneHeader } from '../components/PhoneHeader';
import { PickerField } from '../components/Picker';
import { TeamIcon } from '../components/TeamIcon';
import { useTabTitle } from '../lib/tabs';
import { useTRPC, type RouterOutputs } from '../lib/trpc';
import { useIsPhone } from '../lib/useViewport';

type Label = RouterOutputs['label']['forTeam'][number];

/** Linear's label colors. A label's color is data, so it is painted with an inline style. */
const LABEL_COLORS = [
  '#95a2b3',
  '#5e6ad2',
  '#26b5ce',
  '#0f783c',
  '#4cb782',
  '#f2c94c',
  '#f2994a',
  '#f7c8c1',
  '#eb5757',
  '#bb87fc',
];
const randomColor = () => LABEL_COLORS[Math.floor(Math.random() * LABEL_COLORS.length)]!;

/** Where the new-label row is: a top-level label, a group, or a label inside a group. */
type Adding = { kind: 'label'; parentId?: string } | { kind: 'group' };

type SortKey = 'name' | 'issues' | 'lastApplied' | 'created';
type Sort = { key: SortKey; desc: boolean };

const compare: Record<SortKey, (a: Label, b: Label) => number> = {
  name: (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
  issues: (a, b) => a.issueCount - b.issueCount,
  // Never applied (or before it was recorded) sorts as the oldest.
  lastApplied: (a, b) =>
    (a.lastAppliedAt ? new Date(a.lastAppliedAt).getTime() : 0) -
    (b.lastAppliedAt ? new Date(b.lastAppliedAt).getTime() : 0),
  created: (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
};

/** Desktop columns: name, description, issues, last applied, created, actions. */
const COLUMNS = 'desk:grid-cols-[minmax(10rem,15rem)_minmax(0,1fr)_4.5rem_7.5rem_5.5rem_3.5rem]';

/**
 * `/settings/labels?team=KEY`, after Linear's "Issue labels" settings page: one team's own labels
 * as a table (name, description, issues, last applied, created; click a heading to sort), with label
 * groups as folding rows whose labels are indented under them. Names and descriptions edit in
 * place, the dot picks a color, and the "…" menu moves a label in or out of a group or deletes it.
 * A group's labels are exclusive on an issue (the picker swaps them), so a label can't move into a
 * group while an issue also has one of its labels — the server says so in a toast. Labels are per
 * team (sub-teams use their ancestors'), so the page shows one team at a time.
 */
export function LabelSettingsPage() {
  const trpc = useTRPC();
  const phone = useIsPhone();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const { data: teams } = useQuery(trpc.team.list.queryOptions());
  const team = teams?.find((t) => t.key === params.get('team')?.toUpperCase()) ?? teams?.[0];
  const teamId = team?.id ?? '';
  const { data: labels, isPending } = useQuery(
    trpc.label.forTeam.queryOptions({ teamId }, { enabled: !!teamId }),
  );
  useTabTitle('Labels');

  const [filter, setFilter] = useState('');
  const [sort, setSort] = useState<Sort>({ key: 'name', desc: false });
  const [adding, setAdding] = useState<Adding | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState<Label | null>(null);

  const refreshLabels = () => queryClient.invalidateQueries(trpc.label.pathFilter());
  // A rename, a move or a delete changes the labels shown on issues everywhere.
  const refreshAll = () => queryClient.invalidateQueries();

  const create = useMutation(
    trpc.label.create.mutationOptions({
      meta: { errorToast: "Couldn't add the label" },
      onSuccess: (created) => {
        setAdding(null);
        if (created.parentId) {
          setCollapsed((c) => {
            const next = new Set(c);
            next.delete(created.parentId!);
            return next;
          });
        }
      },
      onSettled: refreshLabels,
    }),
  );
  const update = useMutation(
    trpc.label.update.mutationOptions({
      meta: { errorToast: "Couldn't change the label" },
      onSettled: refreshAll,
    }),
  );
  const remove = useMutation(
    trpc.label.delete.mutationOptions({
      meta: { errorToast: "Couldn't delete the label" },
      onSuccess: () => setDeleting(null),
      onSettled: refreshAll,
    }),
  );

  const all = labels ?? [];
  const groups = all.filter((l) => l.isGroup).toSorted(compare.name);
  const q = filter.trim().toLowerCase();
  const matches = (l: Label) => !q || l.name.toLowerCase().includes(q);
  // Ties always read by name, A to Z, whichever way the column sorts.
  const ordered = (list: Label[]) =>
    list.toSorted((a, b) => (sort.desc ? -1 : 1) * compare[sort.key](a, b) || compare.name(a, b));
  const children = (g: Label) => ordered(all.filter((l) => l.parentId === g.id));
  // Top level: groups and ungrouped labels. A group shows if it or one of its labels matches;
  // while filtering, every group is open.
  const top = ordered(
    all.filter((l) => !l.parentId && (matches(l) || (l.isGroup && children(l).some(matches)))),
  );

  const toggleGroup = (id: string) =>
    setCollapsed((c) => {
      const next = new Set(c);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const row = (label: Label, depth: 0 | 1) => (
    <LabelRow
      key={label.id}
      label={label}
      depth={depth}
      phone={phone}
      groups={groups}
      open={!collapsed.has(label.id) || !!q}
      onToggle={() => toggleGroup(label.id)}
      onAddToGroup={() => setAdding({ kind: 'label', parentId: label.id })}
      onChange={(patch) => update.mutate({ id: label.id, ...patch })}
      onDelete={() => setDeleting(label)}
    />
  );

  const newRow = (a: Adding, depth: 0 | 1) => (
    <NewLabelRow
      key={`new:${a.kind === 'label' ? (a.parentId ?? '') : 'group'}`}
      isGroup={a.kind === 'group'}
      depth={depth}
      pending={create.isPending}
      onCancel={() => setAdding(null)}
      onSubmit={(name, color) =>
        create.mutate({
          teamId,
          name,
          color,
          isGroup: a.kind === 'group',
          parentId: a.kind === 'label' ? a.parentId : undefined,
        })
      }
    />
  );

  const heading = (key: SortKey, text: string, className?: string) => {
    const active = sort.key === key;
    const Arrow = active && sort.desc ? ArrowUp : ArrowDown;
    return (
      <Button
        type="button"
        variant="ghost"
        size="xs"
        aria-sort={active ? (sort.desc ? 'descending' : 'ascending') : undefined}
        onClick={() =>
          setSort((s) => (s.key === key ? { key, desc: !s.desc } : { key, desc: key !== 'name' }))
        }
        className={cn('-ml-1.5 justify-start px-1.5 font-normal text-muted-foreground', className)}
      >
        {text}
        <Arrow className={cn('size-3!', !active && 'invisible')} />
      </Button>
    );
  };

  return (
    <div>
      {phone ? (
        <PhoneHeader fallback="/settings/workspace" />
      ) : (
        <div className="flex h-10 items-center px-4">
          <Button variant="ghost" size="sm" asChild className="-ml-2 text-muted-foreground">
            <Link to="/settings/workspace">
              <ChevronLeft /> Settings
            </Link>
          </Button>
        </div>
      )}
      <div className="mx-auto max-w-5xl px-4 pt-4 pb-12 desk:pt-8">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-xl font-semibold tracking-tight">Issue labels</h1>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={!teamId}
              onClick={() => setAdding({ kind: 'group' })}
            >
              New group
            </Button>
            <Button size="sm" disabled={!teamId} onClick={() => setAdding({ kind: 'label' })}>
              New label
            </Button>
          </div>
        </div>

        <div className="mb-2 flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && setFilter('')}
              placeholder="Filter by name…"
              aria-label="Filter labels"
              className="h-7 border-transparent bg-transparent pl-7 shadow-none"
            />
          </div>
          {teams && teams.length > 1 && (
            <div className="w-44 shrink-0">
              <PickerField
                value={teamId}
                label="Team"
                searchable
                options={teams.map((t) => ({
                  value: t.id,
                  label: t.name,
                  keywords: [t.key],
                  indent: t.depth,
                  icon: <TeamIcon icon={t.icon} teamKey={t.key} className="size-3.5 text-[8px]" />,
                }))}
                onChange={(id) => {
                  const key = teams.find((t) => t.id === id)?.key;
                  if (key) setParams({ team: key }, { replace: true });
                  setAdding(null);
                }}
              />
            </div>
          )}
        </div>

        {!phone && (
          <div
            role="row"
            className={cn('grid h-8 items-center gap-3 border-b border-border px-2', COLUMNS)}
          >
            <span className="pl-7">{heading('name', 'Name')}</span>
            <span className="text-xs text-muted-foreground">Description</span>
            {heading('issues', 'Issues')}
            {heading('lastApplied', 'Last applied')}
            {heading('created', 'Created')}
            <span />
          </div>
        )}

        <div role="table" aria-label="Labels" className="divide-y divide-border">
          {adding && !(adding.kind === 'label' && adding.parentId) && newRow(adding, 0)}
          {top.map((l) => {
            const open = !collapsed.has(l.id) || !!q;
            const inside = children(l).filter((c) => matches(c) || matches(l));
            return [
              row(l, 0),
              ...(l.isGroup && open ? inside.map((c) => row(c, 1)) : []),
              adding?.kind === 'label' && adding.parentId === l.id && open
                ? newRow(adding, 1)
                : null,
            ];
          })}
        </div>
        {(isPending || !teams) && <Loading />}
        {labels && !top.length && !adding && (
          <p className="px-2 py-4 text-sm text-muted-foreground">
            {q
              ? 'No labels match.'
              : 'No labels yet. Labels are also created by typing a new name in an issue’s label picker.'}
          </p>
        )}
        {team && (
          <p className="mt-6 text-xs text-muted-foreground">
            These labels are offered on the issues of {team.name} and its sub-teams. An issue takes
            at most one label of a group.
          </p>
        )}
      </div>
      {deleting && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setDeleting(null)}
          title={`Delete ${deleting.isGroup ? 'label group' : 'label'} “${deleting.name}”?`}
          description={
            deleting.isGroup
              ? 'Its labels stay, ungrouped, and keep their issues.'
              : deleting.issueCount === 0
                ? 'No issues use this label.'
                : `It comes off ${deleting.issueCount === 1 ? '1 issue' : `${deleting.issueCount} issues`}.`
          }
          confirmLabel={deleting.isGroup ? 'Delete group' : 'Delete label'}
          pending={remove.isPending}
          onConfirm={() => remove.mutate({ id: deleting.id })}
        />
      )}
    </div>
  );
}

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
const monthDay = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const monthYear = new Intl.DateTimeFormat(undefined, { month: 'short', year: 'numeric' });

/** "20 hours ago", "6 days ago", "4 weeks ago", like Linear's "Last applied". */
function ago(at: Date) {
  const seconds = (Date.now() - at.getTime()) / 1000;
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ['year', 365 * 86_400],
    ['month', 30 * 86_400],
    ['week', 7 * 86_400],
    ['day', 86_400],
    ['hour', 3600],
    ['minute', 60],
  ];
  const step = units.find(([, size]) => seconds >= size);
  return step ? relative.format(-Math.floor(seconds / step[1]), step[0]) : 'just now';
}

/** "Sep 21" this year, "Aug 2025" before, like Linear's "Created". */
function created(at: Date) {
  return at.getFullYear() === new Date().getFullYear() ? monthDay.format(at) : monthYear.format(at);
}

const hoverOnly =
  'opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 pointer-coarse:opacity-100';

function LabelRow({
  label,
  depth,
  phone,
  groups,
  open,
  onToggle,
  onAddToGroup,
  onChange,
  onDelete,
}: {
  label: Label;
  depth: 0 | 1;
  phone: boolean;
  groups: Label[];
  open: boolean;
  onToggle: () => void;
  onAddToGroup: () => void;
  onChange: (patch: {
    name?: string;
    color?: string;
    description?: string | null;
    parentId?: string | null;
  }) => void;
  onDelete: () => void;
}) {
  const deleting = useRef(false);
  const otherGroups = groups.filter((g) => g.id !== label.parentId);
  const lastApplied = label.lastAppliedAt ? new Date(label.lastAppliedAt) : null;
  const createdAt = new Date(label.createdAt);
  return (
    <div
      role="row"
      className={cn(
        'group flex items-center gap-3 rounded-md px-2 hover:bg-accent/50 desk:grid',
        COLUMNS,
        phone ? 'h-11' : 'h-9',
      )}
    >
      <div className={cn('flex min-w-0 flex-1 items-center gap-1.5', depth && 'pl-5')}>
        {label.isGroup ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={open ? `Collapse ${label.name}` : `Expand ${label.name}`}
            aria-expanded={open}
            onClick={onToggle}
            className="shrink-0 text-muted-foreground"
          >
            <ChevronRight className={cn('transition-transform', open && 'rotate-90')} />
          </Button>
        ) : (
          <span className="size-5 shrink-0" />
        )}
        <ColorPicker
          value={label.color}
          onChange={(color) => onChange({ color })}
          name={label.name}
        >
          {label.isGroup ? <GroupDot color={label.color} /> : <LabelDot color={label.color} />}
        </ColorPicker>
        <InlineInput
          // Keyed by name, so a rename from elsewhere (or a refused one) resets the field.
          key={`name:${label.name}`}
          defaultValue={label.name}
          aria-label={label.isGroup ? 'Group name' : 'Label name'}
          maxLength={50}
          onBlur={(e) => {
            const next = e.target.value.trim();
            if (next && next !== label.name) onChange({ name: next });
            else e.target.value = label.name;
          }}
          onKeyDown={blurOnEnter(label.name)}
          enterKeyHint={phone ? 'done' : undefined}
          className={cn('min-w-0 flex-1', phone ? 'h-9 text-base desk:text-base' : 'h-7 text-sm')}
        />
      </div>
      {!phone && (
        <InlineInput
          key={`description:${label.description ?? ''}`}
          defaultValue={label.description ?? ''}
          aria-label="Description"
          placeholder="Add description…"
          maxLength={200}
          onBlur={(e) => {
            const next = e.target.value.trim();
            if (next !== (label.description ?? '')) onChange({ description: next || null });
          }}
          onKeyDown={blurOnEnter(label.description ?? '')}
          className="h-7 min-w-0 text-sm text-muted-foreground placeholder:opacity-0 group-hover:placeholder:opacity-100 focus:placeholder:opacity-100"
        />
      )}
      <span className="shrink-0 text-sm tabular-nums">
        {phone
          ? label.issueCount === 1
            ? '1 issue'
            : `${label.issueCount} issues`
          : label.issueCount}
      </span>
      {!phone && (
        <span className="truncate text-sm text-muted-foreground">
          {lastApplied ? <time dateTime={lastApplied.toISOString()}>{ago(lastApplied)}</time> : '—'}
        </span>
      )}
      {!phone && (
        <time dateTime={createdAt.toISOString()} className="text-sm text-muted-foreground">
          {created(createdAt)}
        </time>
      )}
      <div className="flex shrink-0 items-center justify-end">
        {label.isGroup && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={`Add label to ${label.name}`}
                onClick={onAddToGroup}
                className={cn('text-muted-foreground', !phone && hoverOnly)}
              >
                <Plus />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Add label to group</TooltipContent>
          </Tooltip>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={`${label.name} actions`}
              className={cn('text-muted-foreground', !phone && hoverOnly)}
            >
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            className="min-w-44"
            onCloseAutoFocus={(e) => {
              if (!deleting.current) return;
              e.preventDefault();
              deleting.current = false;
              onDelete();
            }}
          >
            {!label.isGroup && otherGroups.length > 0 && (
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <FolderInput /> Move to group
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="min-w-40">
                  {otherGroups.map((g) => (
                    <DropdownMenuItem key={g.id} onSelect={() => onChange({ parentId: g.id })}>
                      <GroupDot color={g.color} /> {g.name}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            )}
            {label.parentId && (
              <DropdownMenuItem onSelect={() => onChange({ parentId: null })}>
                <FolderOutput /> Remove from group
              </DropdownMenuItem>
            )}
            {!label.isGroup && (otherGroups.length > 0 || label.parentId) && (
              <DropdownMenuSeparator />
            )}
            <DropdownMenuItem variant="destructive" onSelect={() => (deleting.current = true)}>
              <Trash2 /> {label.isGroup ? 'Delete group' : 'Delete label'}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}

/** Enter saves (by blurring); Esc puts `saved` back first. */
const blurOnEnter = (saved: string) => (e: KeyboardEvent<HTMLInputElement>) => {
  if (e.key === 'Enter') e.currentTarget.blur();
  if (e.key === 'Escape') {
    e.currentTarget.value = saved;
    e.currentTarget.blur();
  }
};

/** A group's mark: four dots in its color, like Linear's. */
function GroupDot({ color }: { color: string }) {
  return (
    <span aria-hidden className="grid size-2.5 shrink-0 grid-cols-2 gap-px">
      {[0, 1, 2, 3].map((i) => (
        <span key={i} style={{ backgroundColor: color }} className="rounded-full" />
      ))}
    </span>
  );
}

/** The dot as a button that opens a palette of Linear's label colors. */
function ColorPicker({
  value,
  name,
  onChange,
  children,
}: {
  value: string;
  name: string;
  onChange: (color: string) => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={`Change color of ${name}`}
          className="shrink-0"
        >
          {children}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-2">
        <div className="grid grid-cols-5 gap-1">
          {LABEL_COLORS.map((color) => (
            <Button
              key={color}
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={color}
              aria-pressed={color === value.toLowerCase()}
              onClick={() => {
                onChange(color);
                setOpen(false);
              }}
              className="aria-pressed:bg-accent"
            >
              <LabelDot color={color} className="size-3" />
            </Button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function NewLabelRow({
  isGroup,
  depth,
  pending,
  onCancel,
  onSubmit,
}: {
  isGroup: boolean;
  depth: 0 | 1;
  pending: boolean;
  onCancel: () => void;
  onSubmit: (name: string, color: string) => void;
}) {
  const [name, setName] = useState('');
  const [color, setColor] = useState(randomColor);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim() && !pending) onSubmit(name.trim(), color);
  };
  return (
    <form
      onSubmit={submit}
      className={cn(
        'flex h-11 items-center gap-1.5 pr-2',
        depth ? 'pl-[3.375rem]' : 'pl-[2.125rem]',
      )}
    >
      <ColorPicker value={color} name="the new label" onChange={setColor}>
        {isGroup ? <GroupDot color={color} /> : <LabelDot color={color} />}
      </ColorPicker>
      <Input
        autoFocus
        value={name}
        maxLength={50}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && onCancel()}
        placeholder={isGroup ? 'Group name' : 'Label name'}
        className="h-7 max-w-80 min-w-0 flex-1"
      />
      <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
        Cancel
      </Button>
      <Button type="submit" size="sm" disabled={!name.trim() || pending}>
        {isGroup ? 'Create group' : 'Create label'}
      </Button>
    </form>
  );
}
