import { ChevronDown, Plus } from 'lucide-react';
import { useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useSession, useWorkspaces } from '../lib/auth';
import { openWorkspace } from '../lib/workspace';
import { WorkspaceIcon } from './WorkspaceIcon';

/** The sidebar's title: which workspace this is, and the way to the others. */
export function WorkspaceSwitcher() {
  const { current } = useWorkspaces();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          aria-label={`Workspace: ${current?.name ?? ''}. Switch workspace`}
          className="-ml-1 min-w-0 shrink gap-2 px-1 text-sm font-semibold tracking-tight"
        >
          {current && <WorkspaceIcon name={current.name} image={current.image} />}
          <span className="truncate">{current?.name}</span>
          <ChevronDown className="size-3 text-muted-foreground" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-w-72 min-w-56">
        <WorkspaceMenuItems />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The workspaces to pick from and "New workspace…", in the sidebar's menu and the phone's. */
export function WorkspaceMenuItems() {
  const navigate = useNavigate();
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
          <WorkspaceIcon name={w.name} image={w.image} className="size-4 text-[9px]" />
          <span className="truncate">{w.name}</span>
        </DropdownMenuCheckboxItem>
      ))}
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={() => navigate('/new-workspace')}>
        <Plus /> New workspace…
      </DropdownMenuItem>
    </>
  );
}
