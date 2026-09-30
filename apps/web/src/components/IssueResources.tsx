import { useMutation, useQueryClient } from '@tanstack/react-query';
import { cn } from 'cn';
import {
  ChevronRight,
  Copy,
  ExternalLink,
  Globe,
  Link2,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Kbd, KbdGroup } from '@/components/ui/kbd';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useTRPC, type IssueDetail } from '../lib/trpc';
import { When } from './IssueActivity';

/**
 * Linear's "Add link…": URLs attached to an issue, listed under Resources with the page's icon,
 * title and description (read by the server when the link is added). Server side:
 * `services/issue-resources.ts`.
 */

type Resource = IssueDetail['resources'][number];

/** Ctrl+L, like Linear (on every platform: ⌘L is the browser's address bar on a Mac). */
export function useAddLinkHotkey(onOpen: () => void, enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'l') return;
      // Not through a dialog or popover that is already open.
      if (document.querySelector('[role="dialog"][data-state="open"]')) return;
      e.preventDefault();
      onOpen();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onOpen, enabled]);
}

export function AddLinkShortcut() {
  return (
    <KbdGroup className="ml-auto">
      <Kbd>Ctrl</Kbd>
      <Kbd>L</Kbd>
    </KbdGroup>
  );
}

/** What a row shows when the page had no title: the address without its scheme. */
export const linkLabel = (r: { url: string; title: string | null }) =>
  r.title || r.url.replace(/^(https?:\/\/|mailto:)/, '').replace(/\/$/, '');

/** The page's icon, or a globe when it has none or it fails to load. */
export function LinkFavicon({ src, className }: { src: string | null; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return (
      <Globe aria-hidden className={cn('size-3.5 shrink-0 text-muted-foreground', className)} />
    );
  }
  return (
    <img
      src={src}
      alt=""
      referrerPolicy="no-referrer"
      loading="lazy"
      onError={() => setFailed(true)}
      className={cn('size-3.5 shrink-0 rounded-[3px] object-contain', className)}
    />
  );
}

const refreshIssue = (
  queryClient: ReturnType<typeof useQueryClient>,
  trpc: ReturnType<typeof useTRPC>,
) => queryClient.invalidateQueries(trpc.issue.get.pathFilter());

/**
 * "Add link to TSK-12": a URL and an optional title (else the page's own). With `resource`, it
 * edits that link's title instead.
 */
export function LinkDialog({
  issue,
  resource,
  open,
  onOpenChange,
}: {
  issue: Pick<IssueDetail, 'id' | 'identifier'>;
  resource?: Resource;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && <LinkForm issue={issue} resource={resource} onDone={() => onOpenChange(false)} />}
    </Dialog>
  );
}

function LinkForm({
  issue,
  resource,
  onDone,
}: {
  issue: Pick<IssueDetail, 'id' | 'identifier'>;
  resource?: Resource;
  onDone: () => void;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [url, setUrl] = useState(resource?.url ?? '');
  const [title, setTitle] = useState(resource?.title ?? '');
  const onSuccess = async () => {
    await refreshIssue(queryClient, trpc);
    onDone();
  };
  const add = useMutation(
    trpc.issue.addLink.mutationOptions({ meta: { errorToast: false }, onSuccess }),
  );
  const edit = useMutation(
    trpc.issue.updateLink.mutationOptions({ meta: { errorToast: false }, onSuccess }),
  );
  const pending = add.isPending || edit.isPending;
  const error = add.error ?? edit.error;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (pending) return;
    if (resource) edit.mutate({ id: resource.id, title: title.trim() || null });
    else if (url.trim()) add.mutate({ ref: issue.id, url, title: title.trim() || undefined });
  };

  return (
    <DialogContent aria-describedby={undefined} className="top-[15vh] translate-y-0 sm:max-w-md">
      <DialogTitle className="flex items-center gap-2">
        <Link2 className="size-4 text-muted-foreground" />
        {resource ? 'Edit link' : `Add link to ${issue.identifier}`}
      </DialogTitle>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <label className="flex flex-col gap-1.5">
          <span className="text-xs text-muted-foreground">URL</span>
          <Input
            autoFocus={!resource}
            readOnly={!!resource}
            // Not type="url": that refuses "example.com", which the server completes.
            inputMode="url"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://…"
            className={cn(resource && 'text-muted-foreground')}
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-xs text-muted-foreground">
            Title <span className="opacity-70">(optional)</span>
          </span>
          <Input
            autoFocus={!!resource}
            autoComplete="off"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={resource ? linkLabel({ url: resource.url, title: null }) : undefined}
          />
        </label>
        {error && <p className="text-sm text-destructive">{error.message}</p>}
        <div className="mt-1 flex items-center justify-end gap-2">
          <Button type="button" variant="outline" onClick={onDone}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending || (!resource && !url.trim())}>
            {resource ? 'Save' : add.isPending ? 'Adding…' : 'Add link'}
          </Button>
        </div>
      </form>
    </DialogContent>
  );
}

/**
 * The Resources section: a collapsible heading with a "+", then one row per link. `phone` makes
 * the rows taller and the "…" always visible (no hover).
 */
export function IssueResources({
  issue,
  onAdd,
  phone = false,
}: {
  issue: IssueDetail;
  onAdd: () => void;
  phone?: boolean;
}) {
  const [open, setOpen] = useState(true);
  const [editing, setEditing] = useState<Resource | null>(null);
  if (!issue.resources.length) return null;
  return (
    <section className="mt-5">
      <div className="flex items-center gap-1">
        <Button
          variant="ghost"
          size={phone ? 'sm' : 'xs'}
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          className={cn(
            // Not the ghost button's "open" fill: this one is expanded most of the time.
            '-ml-1.5 gap-1 font-medium text-muted-foreground aria-expanded:bg-transparent aria-expanded:text-muted-foreground hover:aria-expanded:bg-muted',
            phone ? 'text-sm' : 'text-xs',
          )}
        >
          <ChevronRight className={cn('transition-transform', open && 'rotate-90')} />
          Resources
          {!open && <span className="font-normal">{issue.resources.length}</span>}
        </Button>
        {!issue.deletedAt && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size={phone ? 'icon-sm' : 'icon-xs'}
                onClick={onAdd}
                aria-label="Add link"
                className="ml-auto text-muted-foreground"
              >
                <Plus />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Add link</TooltipContent>
          </Tooltip>
        )}
      </div>
      {open && (
        <ul className="mt-1">
          {issue.resources.map((r) => (
            <ResourceRow
              key={r.id}
              resource={r}
              phone={phone}
              editable={!issue.deletedAt}
              onEdit={() => setEditing(r)}
            />
          ))}
        </ul>
      )}
      <LinkDialog
        issue={issue}
        resource={editing ?? undefined}
        open={!!editing}
        onOpenChange={(o) => !o && setEditing(null)}
      />
    </section>
  );
}

function ResourceRow({
  resource: r,
  phone,
  editable,
  onEdit,
}: {
  resource: Resource;
  phone: boolean;
  editable: boolean;
  onEdit: () => void;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const remove = useMutation(
    trpc.issue.removeLink.mutationOptions({
      meta: { errorToast: "Couldn't remove the link" },
      onSuccess: () => refreshIssue(queryClient, trpc),
    }),
  );
  const copy = () => navigator.clipboard?.writeText(r.url).catch(() => {});
  // "Edit title…" opens its dialog once the menu has closed: opened earlier, the menu's focus
  // return would dismiss it.
  const editNext = useRef(false);
  return (
    // The title link is stretched over the row; the menu sits above it (a button can't be inside
    // a link).
    <li
      className={cn(
        'group/resource relative -mx-2 flex items-center gap-2 rounded-md px-2 hover:bg-accent',
        phone ? 'h-11 text-base active:bg-accent' : 'h-8',
      )}
    >
      <LinkFavicon src={r.iconUrl} className={cn(phone && 'size-4')} />
      <a
        href={r.url}
        target="_blank"
        rel="noreferrer noopener"
        className={cn(
          'min-w-0 truncate font-medium after:absolute after:inset-0 after:rounded-md focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring/50',
          // With a description the title keeps its width (up to 60%) and the description truncates.
          r.description && 'max-w-[60%] shrink-0',
        )}
      >
        {linkLabel(r)}
      </a>
      {r.description && (
        <span className="min-w-0 flex-1 truncate text-muted-foreground max-sm:hidden">
          {r.description}
        </span>
      )}
      <span
        className={cn(
          'ml-auto shrink-0 text-xs text-muted-foreground',
          !phone && 'group-hover/resource:hidden group-has-[[data-state=open]]/resource:hidden',
          phone && 'hidden',
        )}
      >
        <When at={r.createdAt} />
      </span>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size={phone ? 'icon-sm' : 'icon-xs'}
            aria-label="Link actions"
            className={cn(
              'relative ml-auto shrink-0 text-muted-foreground',
              !phone &&
                'hidden group-hover/resource:inline-flex group-has-[:focus-visible]/resource:inline-flex data-[state=open]:inline-flex',
            )}
          >
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className="min-w-44"
          onCloseAutoFocus={(e) => {
            if (!editNext.current) return;
            e.preventDefault();
            editNext.current = false;
            onEdit();
          }}
        >
          <DropdownMenuItem asChild>
            <a href={r.url} target="_blank" rel="noreferrer noopener">
              <ExternalLink /> Open link
            </a>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={copy}>
            <Copy /> Copy link
          </DropdownMenuItem>
          {editable && (
            <>
              <DropdownMenuItem onSelect={() => (editNext.current = true)}>
                <Pencil /> Edit title…
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => remove.mutate({ id: r.id })}>
                <Trash2 /> Remove link
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}
