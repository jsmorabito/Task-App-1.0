import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { cn } from 'cn';
import { CircleAlert, GripVertical, Plus, Trash2, X } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Kbd } from '@/components/ui/kbd';
import { Switch } from '@/components/ui/switch';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { PRIORITIES } from '../lib/meta';
import { isSubmitChord } from '../lib/shortcuts';
import {
  describeRule,
  sourceLabel,
  SOURCE_LABELS,
  type RuleAction,
  type RuleCondition,
} from '../lib/triageRules';
import { useTRPC, useTRPCClient, type RouterInputs, type RouterOutputs } from '../lib/trpc';
import { ConfirmDialog } from './ConfirmDialog';
import { StatusIcon } from './Icons';
import { AssigneePicker, PriorityPicker, ProjectPicker } from './IssuePickers';
import { LabelsField } from './Labels';
import { Picker, type PickerOption } from './Picker';
import { TeamIcon } from './TeamIcon';

type Rule = RouterOutputs['triageRule']['list']['rules'][number];
type ActionInput = RouterInputs['triageRule']['create']['actions'][number];

/**
 * A triage queue's rules (Linear's triage rules): run top to bottom when an issue enters this
 * queue. Team settings show the team's; Settings shows the workspace triage's (the intake team).
 * Drag to reorder, switch to turn one off, click to edit.
 */
export function TriageRules({
  teamId,
  workspace = false,
  phone = false,
}: {
  teamId: string;
  workspace?: boolean;
  phone?: boolean;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const listKey = trpc.triageRule.list.queryKey({ teamId });
  const { data } = useQuery(trpc.triageRule.list.queryOptions({ teamId }));
  const [editing, setEditing] = useState<Rule | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Rule | null>(null);
  const refresh = () => queryClient.invalidateQueries(trpc.triageRule.pathFilter());

  const update = useMutation(
    trpc.triageRule.update.mutationOptions({
      meta: { errorToast: "Couldn't change the rule" },
      onSettled: refresh,
    }),
  );
  const remove = useMutation(
    trpc.triageRule.delete.mutationOptions({
      meta: { errorToast: "Couldn't delete the rule" },
      onSuccess: () => setDeleting(null),
      onSettled: refresh,
    }),
  );
  // A drop shows the new order at once; quick drops are sent one after another, and only the last
  // to settle rolls back or refetches (like the team's statuses).
  const trpcClient = useTRPCClient();
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const beforeBurst = useRef<typeof data>(undefined);
  const reorderKey = trpc.triageRule.reorder.mutationKey();
  const isLast = () => queryClient.isMutating({ mutationKey: reorderKey }) <= 1;
  const reorder = useMutation({
    ...trpc.triageRule.reorder.mutationOptions({
      meta: { errorToast: "Couldn't reorder the rules" },
      onMutate: async ({ ids }) => {
        await queryClient.cancelQueries({ queryKey: listKey });
        const previous = queryClient.getQueryData(listKey);
        if (isLast()) beforeBurst.current = previous;
        if (previous) {
          const byId = new Map(previous.rules.map((r) => [r.id, r]));
          queryClient.setQueryData(listKey, {
            ...previous,
            rules: ids.map((id) => byId.get(id)!),
          });
        }
      },
      onError: () => {
        if (beforeBurst.current && isLast()) queryClient.setQueryData(listKey, beforeBurst.current);
      },
      onSettled: () => (isLast() ? refresh() : undefined),
    }),
    mutationFn: (input: { teamId: string; ids: string[] }) => {
      const request = queue.current
        .catch(() => {})
        .then(() => trpcClient.triageRule.reorder.mutate(input));
      queue.current = request;
      return request;
    },
  });
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  if (!data?.enabled) return null;
  const rules = data.rules;
  return (
    <div>
      <div className="mb-1 flex h-8 items-center justify-between pr-1 pl-4">
        <span className="text-xs font-medium text-muted-foreground">
          Rules {rules.length ? `· ${rules.length}` : ''}
        </span>
        <Button variant="ghost" size="xs" onClick={() => setEditing('new')}>
          <Plus /> New rule
        </Button>
      </div>
      {rules.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-4 py-3 text-sm text-muted-foreground">
          {workspace
            ? 'Rules route unrouted issues to a team as they arrive (say, anything titled “song” to Music), and can label them or set their priority.'
            : 'Rules act on issues as they arrive in this team’s triage: label them, set the priority or assignee, or accept them straight into the workflow.'}
        </p>
      ) : (
        <div className="divide-y divide-border rounded-lg border border-border bg-panel">
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={({ active, over }) => {
              if (!over || active.id === over.id) return;
              const ids = rules.map((r) => r.id);
              reorder.mutate({
                teamId,
                ids: arrayMove(ids, ids.indexOf(String(active.id)), ids.indexOf(String(over.id))),
              });
            }}
          >
            <SortableContext items={rules} strategy={verticalListSortingStrategy}>
              {rules.map((rule) => (
                <RuleRow
                  key={rule.id}
                  rule={rule}
                  phone={phone}
                  onToggle={(enabled) => update.mutate({ id: rule.id, enabled })}
                  onEdit={() => setEditing(rule)}
                  onDelete={() => setDeleting(rule)}
                />
              ))}
            </SortableContext>
          </DndContext>
        </div>
      )}
      {editing && (
        <RuleDialog
          teamId={teamId}
          workspace={workspace}
          rule={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`Delete the rule “${deleting?.name ?? ''}”?`}
        description="Issues it already changed keep those changes. To pause it instead, switch it off."
        pending={remove.isPending}
        onConfirm={() => deleting && remove.mutate({ id: deleting.id })}
      />
    </div>
  );
}

function RuleRow({
  rule,
  phone,
  onToggle,
  onEdit,
  onDelete,
}: {
  rule: Rule;
  phone: boolean;
  onToggle: (enabled: boolean) => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: rule.id });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform && { ...transform, x: 0 }), transition }}
      className={cn(
        'group relative flex items-start gap-2 bg-panel py-2 pr-2 pl-1 first:rounded-t-lg last:rounded-b-lg',
        isDragging && 'z-10 shadow-sm',
      )}
    >
      <Button
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        type="button"
        size="icon-xs"
        variant="ghost"
        aria-label={`Reorder ${rule.name}`}
        className={cn(
          'mt-0.5 shrink-0 cursor-grab touch-none text-muted-foreground active:cursor-grabbing',
          !phone &&
            'opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100',
        )}
      >
        <GripVertical />
      </Button>
      <Button
        type="button"
        variant="ghost"
        onClick={onEdit}
        className="h-auto min-w-0 flex-1 flex-col items-start gap-0.5 px-1 py-0.5 text-left font-normal whitespace-normal"
      >
        <span className={cn('text-sm font-medium', !rule.enabled && 'text-muted-foreground')}>
          {rule.name}
          {!rule.enabled && <span className="ml-2 text-xs font-normal">Off</span>}
        </span>
        <span className="text-xs text-muted-foreground">
          {describeRule({
            conditions: rule.conditions as RuleCondition[],
            actions: rule.actions as RuleAction[],
          })}
        </span>
        {rule.lastConflict && (
          <span className="flex items-start gap-1 text-xs text-destructive">
            <CircleAlert className="mt-0.5 size-3 shrink-0" />
            <span>
              {rule.lastConflict.identifier}: {rule.lastConflict.message}
            </span>
          </span>
        )}
      </Button>
      <Switch
        className="mt-1"
        checked={rule.enabled}
        aria-label={rule.enabled ? `Turn off ${rule.name}` : `Turn on ${rule.name}`}
        onCheckedChange={onToggle}
      />
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={`Delete ${rule.name}`}
            onClick={onDelete}
            className={cn(
              'mt-0.5 text-muted-foreground',
              !phone &&
                'opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100',
            )}
          >
            <Trash2 />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Delete rule</TooltipContent>
      </Tooltip>
    </div>
  );
}

// --- Editor ---------------------------------------------------------------------------------------

const CONDITION_FIELDS: PickerOption<RuleCondition['field']>[] = [
  { value: 'source', label: 'Source' },
  { value: 'text', label: 'Text' },
  { value: 'labels', label: 'Labels' },
  { value: 'priority', label: 'Priority' },
];
const blankCondition = (field: RuleCondition['field']): RuleCondition =>
  field === 'source'
    ? { field, anyOf: [] }
    : field === 'text'
      ? { field, in: 'either', anyOf: [] }
      : field === 'labels'
        ? { field, op: 'any', anyOf: [] }
        : { field, anyOf: [] };

type ActionType = RuleAction['type'];
const ACTION_TYPES: { value: ActionType; label: string }[] = [
  { value: 'route', label: 'Route to team' },
  { value: 'addLabels', label: 'Add labels' },
  { value: 'priority', label: 'Set priority' },
  { value: 'assignee', label: 'Assign' },
  { value: 'project', label: 'Set project' },
  { value: 'accept', label: 'Accept' },
];
const blankAction = (type: ActionType): RuleAction =>
  type === 'route'
    ? { type }
    : type === 'addLabels'
      ? { type, names: [] }
      : type === 'priority'
        ? { type, value: 2 }
        : type === 'assignee'
          ? { type, assigneeId: null }
          : type === 'project'
            ? { type, projectId: null }
            : { type };

/** The form's actions → the API's (ids; the server validates the rest). */
const toInput = (a: RuleAction): ActionInput => {
  switch (a.type) {
    case 'route':
      return { type: 'route', teamId: a.teamId };
    case 'addLabels':
      return { type: 'addLabels', names: a.names };
    case 'priority':
      return { type: 'priority', value: a.value };
    case 'assignee':
      return { type: 'assignee', assigneeId: a.assigneeId ?? null };
    case 'project':
      return { type: 'project', projectId: a.projectId ?? null };
    case 'accept':
      return a.stateId ? { type: 'accept', stateId: a.stateId } : { type: 'accept' };
  }
};

/** Comma-separated phrases ↔ a condition's values. */
const splitValues = (text: string) =>
  text
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

function RuleDialog({
  teamId,
  workspace,
  rule,
  onClose,
}: {
  teamId: string;
  workspace: boolean;
  rule: Rule | null;
  onClose: () => void;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [name, setName] = useState(rule?.name ?? '');
  // Each condition row has a stable key: a row keeps local state (the typed phrases), so keying by
  // position would hand a removed row's state to the one below it.
  const nextKey = useRef(0);
  const keyed = (c: RuleCondition) => ({ key: nextKey.current++, c });
  const [rows, setRows] = useState(() =>
    ((rule?.conditions as RuleCondition[] | undefined) ?? []).map(keyed),
  );
  const conditions = rows.map((r) => r.c);
  const [actions, setActions] = useState<RuleAction[]>(
    (rule?.actions as RuleAction[] | undefined) ?? [blankAction(workspace ? 'route' : 'addLabels')],
  );
  const options = {
    meta: { errorToast: false as const },
    onSuccess: () => {
      onClose();
      return queryClient.invalidateQueries(trpc.triageRule.pathFilter());
    },
  };
  const create = useMutation(trpc.triageRule.create.mutationOptions(options));
  const update = useMutation(trpc.triageRule.update.mutationOptions(options));
  const pending = create.isPending || update.isPending;
  const error = create.error ?? update.error;
  const ready =
    !!name.trim() &&
    actions.length > 0 &&
    conditions.every((c) => c.anyOf.length > 0) &&
    actions.every((a) =>
      a.type === 'route' ? !!a.teamId : a.type === 'addLabels' ? a.names.length : true,
    );

  const submit = () => {
    if (!ready || pending) return;
    const body = {
      name: name.trim(),
      conditions,
      actions: actions.map(toInput),
    };
    if (rule) update.mutate({ id: rule.id, ...body });
    else create.mutate({ teamId, ...body });
  };
  const setCondition = (key: number, c: RuleCondition) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { key, c } : r)));
  const setAction = (i: number, a: RuleAction) =>
    setActions((as) => as.map((x, j) => (j === i ? a : x)));
  const usedActions = new Set(actions.map((a) => a.type));

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="gap-4 sm:max-w-xl">
        <form
          className="contents"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          onKeyDown={(e) => {
            if (isSubmitChord(e) && e.currentTarget.contains(e.target as Node)) {
              e.preventDefault();
              submit();
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>{rule ? 'Edit rule' : 'New triage rule'}</DialogTitle>
            <DialogDescription>
              Runs when an issue enters this triage, after the rules above it.
            </DialogDescription>
          </DialogHeader>
          <Input
            autoFocus={!rule}
            aria-label="Rule name"
            placeholder="Name, e.g. Songs to Music"
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />

          <section className="grid gap-2">
            <div className="flex h-7 items-center justify-between">
              <h3 className="text-xs font-medium text-muted-foreground">
                When {conditions.length ? 'all of these hold' : 'any issue arrives'}
              </h3>
              <AddMenu
                label="Add condition"
                options={CONDITION_FIELDS}
                onPick={(field) => setRows((rs) => [...rs, keyed(blankCondition(field))])}
              />
            </div>
            {rows.map(({ key, c }) => (
              <ConditionRow
                key={key}
                condition={c}
                teamId={teamId}
                onChange={(next) => setCondition(key, next)}
                onRemove={() => setRows((rs) => rs.filter((r) => r.key !== key))}
              />
            ))}
          </section>

          <section className="grid gap-2">
            <div className="flex h-7 items-center justify-between">
              <h3 className="text-xs font-medium text-muted-foreground">Then</h3>
              <AddMenu
                label="Add action"
                options={ACTION_TYPES.filter((t) => !usedActions.has(t.value))}
                onPick={(type) => setActions((as) => [...as, blankAction(type)])}
              />
            </div>
            {actions.map((a, i) => (
              <ActionRow
                key={a.type}
                action={a}
                teamId={teamId}
                workspace={workspace}
                onChange={(next) => setAction(i, next)}
                onRemove={() => setActions((as) => as.filter((_, j) => j !== i))}
              />
            ))}
            {actions.length === 0 && (
              <p className="text-sm text-muted-foreground">A rule needs at least one action.</p>
            )}
          </section>

          {error && <p className="text-sm text-destructive">{error.message}</p>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!ready || pending}>
              {rule ? 'Save' : 'Create rule'}
              <Kbd className="ml-1">⌘↵</Kbd>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AddMenu<V extends string>({
  label,
  options,
  onPick,
}: {
  label: string;
  options: PickerOption<V>[];
  onPick: (value: V) => void;
}) {
  if (!options.length) return null;
  return (
    <Picker value={'' as V} options={options} onChange={onPick} title={label}>
      <Button type="button" variant="ghost" size="xs" className="text-muted-foreground">
        <Plus /> {label}
      </Button>
    </Picker>
  );
}

/** A compact select: the current option's label on an outline button (rows wrap, not stretch). */
function Choice<V extends string>({
  label,
  value,
  options,
  onChange,
  searchable,
  placeholder,
}: {
  label: string;
  value: V;
  options: PickerOption<V>[];
  onChange: (value: V) => void;
  searchable?: boolean;
  /** Shown while `value` isn't among `options` (loading, or gone). */
  placeholder?: string;
}) {
  const current = options.find((o) => o.value === value);
  return (
    <Picker
      value={value}
      options={options}
      onChange={onChange}
      title={label}
      searchable={searchable}
    >
      <Button type="button" variant="outline" size="sm" aria-label={label} className="max-w-full">
        {current?.icon}
        <span className="truncate">{current?.label ?? placeholder ?? label}</span>
      </Button>
    </Picker>
  );
}

function Row({ children, onRemove }: { children: ReactNode; onRemove: () => void }) {
  return (
    <div className="flex items-start gap-2 rounded-md border border-border bg-panel p-2">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">{children}</div>
      <Button
        type="button"
        size="icon-xs"
        variant="ghost"
        aria-label="Remove"
        onClick={onRemove}
        className="text-muted-foreground"
      >
        <X />
      </Button>
    </div>
  );
}

/** Toggle buttons for a small fixed set of values (sources, priorities). */
function Toggles<V extends string | number>({
  options,
  value,
  onChange,
}: {
  options: { value: V; label: string }[];
  value: V[];
  onChange: (value: V[]) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1">
      {options.map((o) => {
        const on = value.includes(o.value);
        return (
          <Button
            key={String(o.value)}
            type="button"
            size="xs"
            variant={on ? 'secondary' : 'outline'}
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((v) => v !== o.value) : [...value, o.value])}
          >
            {o.label}
          </Button>
        );
      })}
    </div>
  );
}

function ConditionRow({
  condition: c,
  teamId,
  onChange,
  onRemove,
}: {
  condition: RuleCondition;
  teamId: string;
  onChange: (c: RuleCondition) => void;
  onRemove: () => void;
}) {
  const trpc = useTRPC();
  const { data: connectors } = useQuery({
    ...trpc.connector.list.queryOptions(),
    enabled: c.field === 'source',
  });
  // Text keeps what was typed (commas and all) and parses it into values as it goes.
  const [text, setText] = useState(c.field === 'text' ? c.anyOf.join(', ') : '');
  const fieldLabel = CONDITION_FIELDS.find((f) => f.value === c.field)!.label;
  return (
    <Row onRemove={onRemove}>
      <span className="text-sm font-medium">{fieldLabel}</span>
      {c.field === 'source' && (
        <Toggles
          options={[
            ...Object.keys(SOURCE_LABELS).filter((s) => s !== 'obsidian'),
            ...(connectors ?? []).map((x) => x.id).filter((id) => !(id in SOURCE_LABELS)),
          ].map((s) => ({ value: s, label: sourceLabel(s) }))}
          value={c.anyOf}
          onChange={(anyOf) => onChange({ ...c, anyOf })}
        />
      )}
      {c.field === 'text' && (
        <>
          <Choice
            label="Where"
            value={c.in}
            options={[
              { value: 'either', label: 'Title or description' },
              { value: 'title', label: 'Title' },
              { value: 'description', label: 'Description' },
            ]}
            onChange={(where) => onChange({ ...c, in: where })}
          />
          <span className="text-sm text-muted-foreground">contains</span>
          <Input
            aria-label="Phrases"
            placeholder="invoice, receipt"
            className="min-w-40 flex-1"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              onChange({ ...c, anyOf: splitValues(e.target.value) });
            }}
          />
        </>
      )}
      {c.field === 'labels' && (
        <>
          <Choice
            label="Labels"
            value={c.op}
            options={[
              { value: 'any', label: 'Has any of' },
              { value: 'none', label: 'Has none of' },
            ]}
            onChange={(op) => onChange({ ...c, op })}
          />
          <div className="min-w-0 flex-1">
            <LabelsField
              variant="field"
              scope={{ teamId }}
              labels={c.anyOf.map((name) => ({ name }))}
              onChange={(anyOf) => onChange({ ...c, anyOf })}
            />
          </div>
        </>
      )}
      {c.field === 'priority' && (
        <Toggles
          options={PRIORITIES.map((p) => ({ value: p.value as number, label: p.label }))}
          value={c.anyOf}
          onChange={(anyOf) => onChange({ ...c, anyOf })}
        />
      )}
    </Row>
  );
}

function ActionRow({
  action: a,
  teamId,
  workspace,
  onChange,
  onRemove,
}: {
  action: RuleAction;
  teamId: string;
  workspace: boolean;
  onChange: (a: RuleAction) => void;
  onRemove: () => void;
}) {
  const trpc = useTRPC();
  const { data: teams } = useQuery({
    ...trpc.team.list.queryOptions(),
    enabled: a.type === 'route',
  });
  const { data: states } = useQuery({
    ...trpc.state.list.queryOptions({ teamId }),
    enabled: a.type === 'accept' && !workspace,
  });
  const { data: people } = useQuery({
    ...trpc.assignee.list.queryOptions(),
    enabled: a.type === 'assignee',
  });
  const label = ACTION_TYPES.find((t) => t.value === a.type)!.label;
  return (
    <Row onRemove={onRemove}>
      <span className="text-sm font-medium">{label}</span>
      {a.type === 'route' && (
        <Choice
          searchable
          label="Team"
          placeholder={a.teamName ?? 'Choose a team…'}
          value={a.teamId ?? ''}
          options={(teams ?? [])
            .filter((t) => t.id !== teamId)
            .map((t) => ({
              value: t.id,
              label: t.name,
              keywords: [t.key],
              indent: t.depth,
              icon: <TeamIcon icon={t.icon} teamKey={t.key} className="size-3.5 text-[9px]" />,
            }))}
          onChange={(id) =>
            onChange({ type: 'route', teamId: id, teamName: teams?.find((t) => t.id === id)?.name })
          }
        />
      )}
      {a.type === 'addLabels' && (
        <div className="min-w-0 flex-1">
          <LabelsField
            variant="field"
            scope={{ teamId }}
            labels={a.names.map((name) => ({ name }))}
            onChange={(names) => onChange({ type: 'addLabels', names })}
          />
        </div>
      )}
      {a.type === 'priority' && (
        <div className="min-w-0 flex-1">
          <PriorityPicker
            value={a.value}
            onChange={(value) => onChange({ type: 'priority', value })}
          />
        </div>
      )}
      {a.type === 'assignee' && (
        <div className="min-w-0 flex-1">
          <AssigneePicker
            assignee={(() => {
              const p = people?.find((x) => x.id === a.assigneeId);
              return p
                ? { id: p.id, name: p.name, kind: p.kind }
                : a.assigneeId
                  ? { id: a.assigneeId, name: a.assigneeName ?? '…', kind: 'agent' }
                  : null;
            })()}
            onChange={(_name, picked) =>
              onChange({
                type: 'assignee',
                assigneeId: picked?.id ?? null,
                assigneeName: picked?.name ?? null,
              })
            }
          />
        </div>
      )}
      {a.type === 'project' && (
        <div className="min-w-0 flex-1">
          <ProjectPicker
            projectId={a.projectId ?? ''}
            project={a.projectId ? { id: a.projectId, name: a.projectName ?? '…' } : null}
            onChange={(id) => onChange({ type: 'project', projectId: id || null })}
          />
        </div>
      )}
      {a.type === 'accept' &&
        (workspace ? (
          <span className="text-sm text-muted-foreground">
            into the routed team’s default status (needs a route)
          </span>
        ) : (
          <Choice
            label="Status"
            placeholder={a.stateName ?? 'Default status'}
            value={a.stateId ?? ''}
            options={[
              { value: '', label: 'Default status' },
              ...(states ?? [])
                .filter((s) => s.type !== 'triage')
                .map((s) => ({ value: s.id, label: s.name, icon: <StatusIcon type={s.type} /> })),
            ]}
            onChange={(id) =>
              onChange(
                id
                  ? {
                      type: 'accept',
                      stateId: id,
                      stateName: states?.find((s) => s.id === id)?.name,
                    }
                  : { type: 'accept' },
              )
            }
          />
        ))}
    </Row>
  );
}
