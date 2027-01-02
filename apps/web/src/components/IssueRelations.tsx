import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { cn } from 'cn';
import { ArrowLeftRight, Copy, OctagonAlert, OctagonX, X, type LucideIcon } from 'lucide-react';
import { useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { IDENTIFIER, issueValue, rank } from '../lib/issueSearch';
import { SHORTCUTS, type Shortcut } from '../lib/shortcuts';
import { toast } from '../lib/toast';
import { useTRPC, type IssueDetail, type RouterInputs } from '../lib/trpc';
import { useShortcut } from '../lib/useShortcut';
import { useIsPhone } from '../lib/useViewport';
import { StatusIcon } from './Icons';
import { PhoneModal, PhoneModalSearch, phoneModalScrollProps } from './Picker';

/**
 * "Mark as": blocked by / blocking / related / duplicate of. One dialog for the whole app
 * (`RelationDialogHost`, mounted by `Layout`), opened with `openRelationDialog` from the issue's
 * "…" menu, its right-click menu and the M-then-… keys. Server side: `services/relations.ts`.
 */

export type RelationKind = RouterInputs['issue']['addRelation']['kind'];
type Relations = IssueDetail['relations'];
type Related = Relations['blockedBy'][number];

export const RELATION_KINDS: {
  kind: RelationKind;
  /** The menu item. */
  label: string;
  /** "Mark TSK-12 as …" */
  verb: string;
  Icon: LucideIcon;
  shortcut: Shortcut;
}[] = [
  {
    kind: 'blockedBy',
    label: 'Blocked by…',
    verb: 'blocked by',
    Icon: OctagonX,
    shortcut: SHORTCUTS.markBlockedBy,
  },
  {
    kind: 'blocking',
    label: 'Blocking…',
    verb: 'blocking',
    Icon: OctagonAlert,
    shortcut: SHORTCUTS.markBlocking,
  },
  {
    kind: 'related',
    label: 'Related to…',
    verb: 'related to',
    Icon: ArrowLeftRight,
    shortcut: SHORTCUTS.markRelated,
  },
  {
    kind: 'duplicateOf',
    label: 'Duplicate of…',
    verb: 'a duplicate of',
    Icon: Copy,
    shortcut: SHORTCUTS.markDuplicate,
  },
];

/** The sections of the issue's properties, from its side. */
const SECTIONS: { group: keyof Relations; label: string; Icon: LucideIcon }[] = [
  { group: 'blockedBy', label: 'Blocked by', Icon: OctagonX },
  { group: 'blocking', label: 'Blocking', Icon: OctagonAlert },
  { group: 'related', label: 'Related', Icon: ArrowLeftRight },
  { group: 'duplicateOf', label: 'Duplicate of', Icon: Copy },
  { group: 'duplicates', label: 'Duplicates', Icon: Copy },
];

type Target = {
  issue: { id: string; identifier: string };
  kind: RelationKind;
  /** Say what happened in a toast: the caller (a list row) doesn't show the issue's relations. */
  announce: boolean;
};

// The open dialog, app-wide: whoever asks (a menu, a shortcut on a list row) needn't render it.
let target: Target | null = null;
const listeners = new Set<() => void>();
const setTarget = (next: Target | null) => {
  target = next;
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/**
 * Opens "Mark TSK-12 as …"; `announce` when the result won't show where the user is (a list row).
 * From a menu item, call it from the menu's `onCloseAutoFocus`.
 */
export const openRelationDialog = (
  issue: Target['issue'],
  kind: RelationKind,
  { announce }: { announce: boolean },
) => setTarget({ issue, kind, announce });

/**
 * M then B / X / R / M on `issue` (its page, or the selected row); null binds nothing. `announce`
 * as for `openRelationDialog`.
 */
export function useRelationShortcuts(
  issue: Target['issue'] | null | undefined,
  { announce }: { announce: boolean },
) {
  const on = { enabled: !!issue };
  const open = (kind: RelationKind) => () => issue && openRelationDialog(issue, kind, { announce });
  useShortcut(SHORTCUTS.markBlockedBy, open('blockedBy'), on);
  useShortcut(SHORTCUTS.markBlocking, open('blocking'), on);
  useShortcut(SHORTCUTS.markRelated, open('related'), on);
  useShortcut(SHORTCUTS.markDuplicate, open('duplicateOf'), on);
}

function useRefresh() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  // Both issues' pages change (and a duplicate's status), and the activity feeds the inbox.
  return () =>
    Promise.all([
      queryClient.invalidateQueries(trpc.issue.pathFilter()),
      queryClient.invalidateQueries(trpc.milestone.pathFilter()),
      queryClient.invalidateQueries(trpc.inbox.pathFilter()),
    ]);
}

export function RelationDialogHost() {
  const current = useSyncExternalStore(subscribe, () => target);
  return (
    <Dialog open={!!current} onOpenChange={(open) => !open && setTarget(null)}>
      {current && <RelationSearch key={`${current.issue.id}:${current.kind}`} {...current} />}
    </Dialog>
  );
}

function RelationSearch({ issue, kind, announce }: Target) {
  const trpc = useTRPC();
  const refresh = useRefresh();
  const phone = useIsPhone();
  const [query, setQuery] = useState('');
  const issues = useQuery(trpc.issue.list.queryOptions({ limit: 500 }));
  const meta = RELATION_KINDS.find((k) => k.kind === kind)!;
  const title = `Mark ${issue.identifier} as ${meta.verb}…`;

  // How the toast names the picked issue (the mutation gets its uuid). A ref, because the options'
  // `onSuccess` is what runs: picking unmounts this content, and `mutate()` callbacks die with it.
  const pickedLabel = useRef('');
  const add = useMutation(
    trpc.issue.addRelation.mutationOptions({
      meta: { errorToast: "Couldn't relate the issues" },
      onSuccess: () => {
        if (announce) toast(`${issue.identifier} marked as ${meta.verb} ${pickedLabel.current}`);
        return refresh();
      },
    }),
  );
  /** `other` is a uuid or an identifier; `label` is how the toast names it. */
  const pick = (other: string, label: string) => {
    pickedLabel.current = label;
    add.mutate({ ref: issue.id, kind, otherRef: other });
    setTarget(null);
  };

  const q = query.trim().toLowerCase();
  const matches = useMemo(() => {
    const all = (issues.data ?? []).filter((i) => i.id !== issue.id);
    if (!q) return all.slice(0, 50);
    return all
      .map((i) => ({ i, score: rank(issueValue(i), q) }))
      .filter((m) => m.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 50)
      .map((m) => m.i);
  }, [issues.data, issue.id, q]);
  const direct =
    IDENTIFIER.test(q) &&
    q !== issue.identifier.toLowerCase() &&
    !matches.some((i) => i.identifier.toLowerCase() === q)
      ? query.trim().toUpperCase()
      : null;

  if (phone) {
    return (
      <PhoneModal title={title} anchor="top">
        <PhoneModalSearch
          value={query}
          onChange={setQuery}
          placeholder="Search issues"
          onEnter={() =>
            direct ? pick(direct, direct) : matches[0] && pick(matches[0].id, matches[0].identifier)
          }
        />
        <div
          role="listbox"
          aria-label={title}
          onTouchMove={phoneModalScrollProps.onTouchMove}
          className={cn(phoneModalScrollProps.className, 'px-2 pt-1 pb-2')}
        >
          {direct && (
            <Button
              type="button"
              variant="ghost"
              role="option"
              onClick={() => pick(direct, direct)}
              className="h-12 w-full justify-start gap-3 rounded-xl px-3 text-lg font-normal"
            >
              <span className="font-mono">{direct}</span>
            </Button>
          )}
          {matches.map((i) => (
            <Button
              key={i.id}
              type="button"
              variant="ghost"
              role="option"
              onClick={() => pick(i.id, i.identifier)}
              className="h-12 w-full justify-start gap-3 rounded-xl px-3 text-lg font-normal [&_svg:not([class*='size-'])]:size-5"
            >
              <StatusIcon type={i.state.type} />
              <span className="shrink-0 text-base text-muted-foreground">{i.identifier}</span>
              <span className="min-w-0 flex-1 truncate text-left">{i.title}</span>
            </Button>
          ))}
        </div>
      </PhoneModal>
    );
  }

  return (
    <DialogContent
      showCloseButton={false}
      aria-describedby={undefined}
      className="top-[15vh] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-xl"
    >
      <DialogTitle className="flex items-center gap-2 px-3 pt-3 text-xs font-normal text-muted-foreground">
        <meta.Icon className="size-3.5" />
        {title}
      </DialogTitle>
      <Command shouldFilter={false} loop label={title}>
        <CommandInput value={query} onValueChange={setQuery} placeholder="Search issues…" />
        <CommandList className="max-h-[50vh]">
          <CommandEmpty className="text-muted-foreground">
            {issues.isPending ? 'Loading issues…' : 'No issues found.'}
          </CommandEmpty>
          {direct && (
            <CommandItem value={`direct:${direct}`} onSelect={() => pick(direct, direct)}>
              <span className="font-mono">{direct}</span>
            </CommandItem>
          )}
          {matches.map((i) => (
            <CommandItem key={i.id} value={i.id} onSelect={() => pick(i.id, i.identifier)}>
              <StatusIcon type={i.state.type} />
              <span className="min-w-16 shrink-0 text-xs text-muted-foreground">
                {i.identifier}
              </span>
              <span className="min-w-0 flex-1 truncate">{i.title}</span>
            </CommandItem>
          ))}
        </CommandList>
      </Command>
    </DialogContent>
  );
}

/**
 * The issue's relations in its properties: one block per kind it has (Blocked by, Blocking, …),
 * each row a link to the other issue with a remove button (on hover; always shown on phones).
 */
export function IssueRelations({
  issue,
  phone = false,
}: {
  issue: Pick<IssueDetail, 'id' | 'relations'>;
  phone?: boolean;
}) {
  const trpc = useTRPC();
  const refresh = useRefresh();
  const remove = useMutation(
    trpc.issue.removeRelation.mutationOptions({
      meta: { errorToast: "Couldn't remove the relation" },
      onSuccess: refresh,
    }),
  );
  const sections = SECTIONS.filter((s) => issue.relations[s.group].length > 0);
  if (!sections.length) return null;
  return (
    <>
      {sections.map(({ group, label, Icon }) => (
        <section key={group} aria-label={label}>
          <div
            className={cn(
              'mb-1 flex items-center gap-1.5 font-medium text-muted-foreground',
              phone ? 'px-1 text-sm' : 'text-xs',
            )}
          >
            <Icon aria-hidden className="size-3.5" />
            {label}
          </div>
          <ul className="flex flex-col">
            {issue.relations[group].map((other: Related) => (
              <li
                key={other.id}
                className={cn(
                  'group/rel flex items-center gap-1.5 rounded-md hover:bg-accent',
                  phone ? 'h-11 px-1' : 'h-7 pr-0.5 pl-1',
                )}
              >
                <Link
                  to={`/issue/${other.identifier}`}
                  className="flex min-w-0 flex-1 items-center gap-1.5"
                >
                  <StatusIcon type={other.state.type} />
                  <span className="shrink-0 text-xs text-muted-foreground">{other.identifier}</span>
                  <span className="min-w-0 flex-1 truncate">{other.title}</span>
                </Link>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size={phone ? 'icon-sm' : 'icon-xs'}
                      aria-label={`Remove ${label.toLowerCase()} ${other.identifier}`}
                      onClick={() => remove.mutate({ ref: issue.id, otherRef: other.id })}
                      className={cn(
                        'shrink-0 text-muted-foreground',
                        !phone && 'opacity-0 group-hover/rel:opacity-100 focus-visible:opacity-100',
                      )}
                    >
                      <X />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Remove</TooltipContent>
                </Tooltip>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
