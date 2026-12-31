import { useMutation } from '@tanstack/react-query';
import { ChevronDown, Plus } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { useSession, useWorkspaces } from '../lib/auth';
import { useTRPC } from '../lib/trpc';
import { openWorkspace } from '../lib/workspace';
import { suggestSlug, validSlug } from '../lib/workspacePath';
import { suggestTeamKey } from './CreateTeamDialog';

/** The sidebar's title: which workspace this is, and the way to the others. */
export function WorkspaceSwitcher({ onCreate }: { onCreate: () => void }) {
  const { current } = useWorkspaces();
  // The dialog opens once the menu has closed: its focus return would otherwise dismiss it.
  const creating = useRef(false);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          aria-label={`Workspace: ${current?.name ?? ''}. Switch workspace`}
          className="-ml-1 min-w-0 shrink gap-2 px-1 text-sm font-semibold tracking-tight"
        >
          <img src="/logo.svg" alt="" className="size-5 shrink-0 rounded-[5px]" />
          <span className="truncate">{current?.name}</span>
          <ChevronDown className="size-3 text-muted-foreground" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="max-w-72 min-w-56"
        onCloseAutoFocus={(e) => {
          if (!creating.current) return;
          e.preventDefault();
          creating.current = false;
          onCreate();
        }}
      >
        <WorkspaceMenuItems onCreate={() => (creating.current = true)} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The workspaces to pick from and "New workspace…", in the sidebar's menu and the phone's. */
export function WorkspaceMenuItems({ onCreate }: { onCreate: () => void }) {
  const { all, current } = useWorkspaces();
  const email = useSession()?.email;
  return (
    <>
      <DropdownMenuLabel className="truncate">{email ?? 'Workspaces'}</DropdownMenuLabel>
      {all.map((w) => (
        <DropdownMenuCheckboxItem
          key={w.slug}
          checked={w === current}
          onSelect={() => {
            if (w !== current) openWorkspace(w.slug);
          }}
        >
          <span className="truncate">{w.name}</span>
        </DropdownMenuCheckboxItem>
      ))}
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={onCreate}>
        <Plus /> New workspace…
      </DropdownMenuItem>
    </>
  );
}

export function CreateWorkspaceDialog({ onClose }: { onClose: () => void }) {
  const trpc = useTRPC();
  const [name, setName] = useState('');
  // null = follow the name; set once edited by hand.
  const [customSlug, setCustomSlug] = useState<string | null>(null);
  const [customKey, setCustomKey] = useState<string | null>(null);
  const slug = customSlug ?? suggestSlug(name);
  const teamKey = customKey ?? suggestTeamKey(name);

  const create = useMutation(
    trpc.workspace.create.mutationOptions({
      meta: { errorToast: false, refreshFavorites: false }, // shown in the form
      onSuccess: (workspace) => openWorkspace(workspace.slug),
    }),
  );
  // Until the new workspace has loaded over this page.
  const busy = create.isPending || create.isSuccess;
  const valid = !!name.trim() && validSlug(slug) && /^[A-Z][A-Z0-9]{0,4}$/.test(teamKey);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (valid && !busy) create.mutate({ name, slug, teamKey });
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent aria-describedby={undefined} className="top-[15vh] translate-y-0 sm:max-w-md">
        <DialogTitle>Create workspace</DialogTitle>
        <form onSubmit={submit} className="flex flex-col gap-3">
          <p className="text-sm text-muted-foreground">
            It has its own teams, issues and people. Only you are in it until you invite someone.
          </p>
          <label className="flex flex-col gap-1.5">
            <span className="text-xs text-muted-foreground">Name</span>
            <Input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Acme"
              maxLength={60}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-xs text-muted-foreground">Address</span>
            <Input
              value={slug}
              onChange={(e) =>
                setCustomSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))
              }
              placeholder="acme"
              maxLength={40}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              aria-describedby="workspace-address-hint"
              className="font-mono"
            />
            <span id="workspace-address-hint" className="text-xs break-all text-muted-foreground">
              {window.location.host}/w/{slug || 'acme'}. It can't be changed later.
            </span>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-xs text-muted-foreground">Issue prefix</span>
            <Input
              value={teamKey}
              onChange={(e) =>
                setCustomKey(
                  e.target.value
                    .toUpperCase()
                    .replace(/[^A-Z0-9]/g, '')
                    .slice(0, 5),
                )
              }
              placeholder="ACM"
              className="font-mono uppercase"
            />
            <span className="text-xs text-muted-foreground">
              The first team's identifier, used in issue IDs{teamKey ? `, like ${teamKey}-1` : ''}.
            </span>
          </label>
          {create.error && (
            <p role="alert" className="text-sm text-destructive">
              {create.error.message}
            </p>
          )}
          <div className="mt-1 flex items-center justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={!valid || busy}>
              {busy ? 'Creating…' : 'Create workspace'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
