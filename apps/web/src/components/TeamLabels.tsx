import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { cn } from 'cn';
import {
  ChevronRight,
  FolderInput,
  FolderOutput,
  MoreHorizontal,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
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
import { useTRPC, type RouterOutputs } from '../lib/trpc';
import { ConfirmDialog } from './ConfirmDialog';
import { InlineInput } from './InlineField';
import { LabelDot } from './Labels';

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

/**
 * Team settings' "Labels", after Linear's issue labels page: the team's own labels, with label
 * groups as folding rows whose labels are indented under them. Names and descriptions edit in
 * place, the dot picks a color, and the "…" menu moves a label in or out of a group or deletes it.
 * A group's labels are exclusive on an issue (the picker swaps them), so a label can't move into a
 * group while an issue also has one of its labels — the server says so in a toast.
 */
export function TeamLabels({ teamId, phone }: { teamId: string; phone: boolean }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { data: labels } = useQuery(trpc.label.forTeam.queryOptions({ teamId }));
  const [filter, setFilter] = useState('');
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

  if (!labels) return null;

  const groups = labels.filter((l) => l.isGroup);
  const q = filter.trim().toLowerCase();
  const matches = (l: Label) => !q || l.name.toLowerCase().includes(q);
  // Top level: groups and ungrouped labels, by name (the server's order). A group shows if it or
  // one of its labels matches; while filtering, every group is open.
  const children = (g: Label) => labels.filter((l) => l.parentId === g.id);
  const top = labels.filter(
    (l) => !l.parentId && (matches(l) || (l.isGroup && children(l).some(matches))),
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
      key="new"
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

  return (
    <div>
      <div className="mb-3 flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setFilter('')}
            placeholder="Filter by name…"
            aria-label="Filter labels"
            className="h-7 pl-7"
          />
        </div>
        <Button variant="outline" size="sm" onClick={() => setAdding({ kind: 'group' })}>
          New group
        </Button>
        <Button size="sm" onClick={() => setAdding({ kind: 'label' })}>
          New label
        </Button>
      </div>
      <div className="divide-y divide-border rounded-lg border border-border bg-panel">
        {adding && !(adding.kind === 'label' && adding.parentId) && newRow(adding, 0)}
        {top.map((l) => {
          const open = !collapsed.has(l.id) || !!q;
          const inside = children(l).filter((c) => matches(c) || matches(l));
          return [
            row(l, 0),
            ...(l.isGroup && open ? inside.map((c) => row(c, 1)) : []),
            adding?.kind === 'label' && adding.parentId === l.id && open ? newRow(adding, 1) : null,
          ];
        })}
        {!top.length && !adding && (
          <p className="px-4 py-3 text-sm text-muted-foreground">
            {q
              ? 'No labels match.'
              : 'No labels yet. Labels are also created by typing a new name in an issue’s label picker.'}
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
  return (
    <div
      className={cn(
        'group flex items-center gap-2 pr-2 first:rounded-t-lg last:rounded-b-lg',
        phone ? 'h-11' : 'h-9',
        depth ? 'pl-14' : 'pl-2',
      )}
    >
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
        !depth && <span className="size-5 shrink-0" />
      )}
      <ColorPicker value={label.color} onChange={(color) => onChange({ color })} name={label.name}>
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
        className={cn(
          'min-w-0',
          phone ? 'h-9 flex-1 text-base md:text-base' : 'h-7 w-44 shrink-0 text-sm',
        )}
      />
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
          className="h-7 min-w-0 flex-1 text-sm text-muted-foreground placeholder:opacity-0 group-hover:placeholder:opacity-100 focus:placeholder:opacity-100"
        />
      )}
      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
        {label.issueCount === 1 ? '1 issue' : `${label.issueCount} issues`}
      </span>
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
      className={cn('flex h-11 items-center gap-2 pr-3', depth ? 'pl-14' : 'pl-9')}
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
        className="h-7 min-w-0 flex-1"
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
