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
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ChevronDown,
  Folder,
  FolderInput,
  FolderOpen,
  FolderOutput,
  FolderPlus,
  Pencil,
  X,
  StarOff,
  Trash2,
} from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Link, useMatch } from 'react-router';
import { cn } from 'cn';
import { Button } from '@/components/ui/button';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { Input } from '@/components/ui/input';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  applyArrangement,
  arrangementOf,
  buildTree,
  drop,
  flatten,
  project,
  type Arrangement,
} from '../lib/favoriteTree';
import { useFavorites } from '../lib/favorites';
import { useTRPC, useTRPCClient, type FavoriteItem, type RouterOutputs } from '../lib/trpc';
import { InitiativeStatusIcon, ProjectStatusIcon, StatusIcon } from './Icons';
import { SidebarLinkItems } from './SidebarContextMenu';
import { SidebarSection, sidebarRowCls } from './SidebarSection';
import { TeamIcon } from './TeamIcon';
import { workspaceKey } from '../lib/workspace';

type FavoriteFolder = RouterOutputs['favorite']['list']['folders'][number];

/** A folder's favorites are indented by this much; dragging a row this far sideways nests it. */
const INDENT = 20;

export function favoritePath(f: FavoriteItem) {
  switch (f.kind) {
    case 'issue':
      return `/issue/${f.identifier}`;
    case 'project':
      return `/project/${f.targetId}`;
    case 'initiative':
      return `/initiative/${f.targetId}`;
    case 'team':
      return `/team/${f.key}`;
  }
}

export function FavoriteIcon({ favorite: f }: { favorite: FavoriteItem }) {
  switch (f.kind) {
    case 'issue':
      return <StatusIcon type={f.stateType} />;
    case 'project':
      return <ProjectStatusIcon status={f.status} />;
    case 'initiative':
      return <InitiativeStatusIcon status={f.status} />;
    case 'team':
      return <TeamIcon icon={f.icon} teamKey={f.key} className="size-3.5 text-[9px]" />;
  }
}

const COLLAPSED_KEY = workspaceKey('favorite-folders-collapsed');

/** The folders folded shut, per browser (like the sidebar sections). */
function useCollapsedFolders() {
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '[]') as string[]);
    } catch {
      return new Set();
    }
  });
  useEffect(() => {
    try {
      if (collapsed.size) localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...collapsed]));
      else localStorage.removeItem(COLLAPSED_KEY);
    } catch {
      // Unavailable (private mode): folders just won't stay folded across reloads.
    }
  }, [collapsed]);
  const toggle = (id: string, shut?: boolean) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (shut ?? !prev.has(id)) next.add(id);
      else next.delete(id);
      return next;
    });
  return [collapsed, toggle] as const;
}

/**
 * Linear's Favorites: issues, projects, initiatives and teams the owner starred, optionally in
 * folders (one level deep). Hidden until there is a favorite or a folder. Drag a row to reorder it;
 * drag a favorite sideways to move it into or out of the folder above it (the tree logic is
 * `lib/favoriteTree.ts`). Right-click for "Move to folder", rename and delete.
 */
export function SidebarFavorites() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { data } = useFavorites();
  const listKey = trpc.favorite.list.queryKey();
  const [collapsed, toggleFolder] = useCollapsedFolders();
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ activeId: string; overId: string; dx: number } | null>(null);
  // A drag ends with a click on the row it was dropped on; that click must not navigate (or fold).
  const justDragged = useRef(false);
  const endDrag = () => {
    setDrag(null);
    setTimeout(() => (justDragged.current = false), 100);
  };

  // Like the milestone reorder (`ProjectDetailPage`): quick successive drops are sent one after
  // another (`queue`), so the server applies them in order, and only the last one to settle rolls
  // back or refetches — an earlier one doing it would show an intermediate order, or undo a later
  // drop that is still queued. A failed burst rolls back to the arrangement before the burst.
  const trpcClient = useTRPCClient();
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const beforeBurst = useRef<typeof data>(undefined);
  const arrangeKey = trpc.favorite.arrange.mutationKey();
  const isLastArrange = () => queryClient.isMutating({ mutationKey: arrangeKey }) <= 1;
  const arrange = useMutation({
    ...trpc.favorite.arrange.mutationOptions({
      meta: { errorToast: "Couldn't move the favorite", refreshFavorites: false },
      onMutate: async ({ entries }) => {
        await queryClient.cancelQueries({ queryKey: listKey });
        const previous = queryClient.getQueryData(listKey);
        if (isLastArrange()) beforeBurst.current = previous;
        if (previous) queryClient.setQueryData(listKey, applyArrangement(previous, entries));
      },
      onError: () => {
        if (beforeBurst.current && isLastArrange()) {
          queryClient.setQueryData(listKey, beforeBurst.current);
        }
      },
      onSettled: () =>
        isLastArrange() ? queryClient.invalidateQueries({ queryKey: listKey }) : undefined,
    }),
    mutationFn: (input: { entries: Arrangement }) => {
      const request = queue.current
        .catch(() => {})
        .then(() => trpcClient.favorite.arrange.mutate(input));
      queue.current = request;
      return request;
    },
  });
  const remove = useMutation(
    trpc.favorite.remove.mutationOptions({
      meta: { errorToast: "Couldn't remove from favorites" },
    }),
  );
  const move = useMutation(
    trpc.favorite.move.mutationOptions({ meta: { errorToast: "Couldn't move the favorite" } }),
  );
  const createFolder = useMutation(
    trpc.favorite.createFolder.mutationOptions({
      meta: { errorToast: "Couldn't create the folder" },
      // Name it in place, like Linear.
      onSuccess: (folder) => setRenamingId(folder.id),
    }),
  );
  const renameFolder = useMutation(
    trpc.favorite.renameFolder.mutationOptions({
      meta: { errorToast: "Couldn't rename the folder" },
    }),
  );
  const deleteFolder = useMutation(
    trpc.favorite.deleteFolder.mutationOptions({
      meta: { errorToast: "Couldn't delete the folder" },
    }),
  );

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
    // Space lifts (not Enter, which follows the link); arrows move, Space/Enter drop.
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter'] },
    }),
  );

  if (!data || (!data.favorites.length && !data.folders.length)) return null;

  const tree = buildTree(data.folders, data.favorites);
  const favoriteById = new Map(data.favorites.map((f) => [f.id, f]));
  const folderById = new Map(data.folders.map((d) => [d.id, d]));
  // While a folder is dragged its favorites travel with it: shown folded.
  const hidden =
    drag && folderById.has(drag.activeId) ? new Set([...collapsed, drag.activeId]) : collapsed;
  const rows = flatten(tree, hidden);
  const projected = drag ? project(rows, drag.activeId, drag.overId, drag.dx, INDENT) : null;

  const moveMenu = (favorite: FavoriteItem) =>
    (data.folders.length > 0 || favorite.folderId) && (
      <ContextMenuSub>
        <ContextMenuSubTrigger>
          <FolderInput /> Move to folder
        </ContextMenuSubTrigger>
        <ContextMenuSubContent>
          {tree.flatMap((e) =>
            e.type === 'folder'
              ? [
                  <ContextMenuItem
                    key={e.id}
                    disabled={favorite.folderId === e.id}
                    onSelect={() => {
                      toggleFolder(e.id, false);
                      move.mutate({ id: favorite.id, folderId: e.id });
                    }}
                  >
                    <Folder /> {e.folder.name}
                  </ContextMenuItem>,
                ]
              : [],
          )}
          {favorite.folderId && (
            <>
              {data.folders.length > 0 && <ContextMenuSeparator />}
              <ContextMenuItem onSelect={() => move.mutate({ id: favorite.id, folderId: null })}>
                <FolderOutput /> Remove from folder
              </ContextMenuItem>
            </>
          )}
        </ContextMenuSubContent>
      </ContextMenuSub>
    );

  return (
    <SidebarSection
      id="favorites"
      title="Favorites"
      actions={
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Create folder"
              className="text-muted-foreground"
              disabled={createFolder.isPending}
              onClick={() => createFolder.mutate({ name: 'New folder' })}
            >
              <FolderPlus />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Create folder</TooltipContent>
        </Tooltip>
      }
    >
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={({ active }) => {
          // Set from the start: the drop's click can arrive before `onDragEnd` runs.
          justDragged.current = true;
          setDrag({ activeId: String(active.id), overId: String(active.id), dx: 0 });
        }}
        onDragMove={({ active, over, delta }) =>
          setDrag({
            activeId: String(active.id),
            overId: String(over?.id ?? active.id),
            dx: delta.x,
          })
        }
        onDragCancel={endDrag}
        onDragEnd={({ active, over, delta }) => {
          endDrag();
          if (!over) return;
          const entries = drop(
            tree,
            collapsed,
            String(active.id),
            String(over.id),
            delta.x,
            INDENT,
          );
          if (JSON.stringify(entries) !== JSON.stringify(arrangementOf(tree))) {
            arrange.mutate({ entries });
          }
        }}
      >
        <SortableContext items={rows.map((r) => r.id)} strategy={verticalListSortingStrategy}>
          {rows.map((row) => {
            if (row.type === 'folder') {
              const folder = folderById.get(row.id)!;
              return (
                <FolderRow
                  key={row.id}
                  folder={folder}
                  open={!hidden.has(row.id)}
                  renaming={renamingId === row.id}
                  justDragged={justDragged}
                  onToggle={() => toggleFolder(row.id)}
                  onStartRename={() => setRenamingId(row.id)}
                  onRename={(name) => {
                    setRenamingId(null);
                    if (name && name !== folder.name) renameFolder.mutate({ id: row.id, name });
                  }}
                  onDelete={() => deleteFolder.mutate({ id: row.id })}
                />
              );
            }
            const favorite = favoriteById.get(row.id)!;
            return (
              <FavoriteRow
                key={row.id}
                favorite={favorite}
                // The dragged row shows where it would land: indented when it would go in a folder.
                depth={row.id === drag?.activeId && projected ? projected.depth : row.depth}
                justDragged={justDragged}
                onRemove={() => remove.mutate({ kind: favorite.kind, id: favorite.targetId })}
                menu={
                  <>
                    {moveMenu(favorite)}
                    <ContextMenuItem
                      onSelect={() => remove.mutate({ kind: favorite.kind, id: favorite.targetId })}
                    >
                      <StarOff /> Remove from favorites
                    </ContextMenuItem>
                    <ContextMenuSeparator />
                    <SidebarLinkItems path={favoritePath(favorite)} />
                  </>
                }
              />
            );
          })}
        </SortableContext>
      </DndContext>
    </SidebarSection>
  );
}

/** Sortable styles: vertical only, since a list has nowhere to go sideways. */
function sortableStyle(
  transform: Parameters<typeof CSS.Translate.toString>[0],
  transition: string | undefined,
): CSSProperties {
  return {
    transform: CSS.Translate.toString(transform && { ...transform, x: 0 }),
    transition,
  };
}

function FavoriteRow({
  favorite: f,
  depth,
  justDragged,
  menu,
  onRemove,
}: {
  onRemove: () => void;
  favorite: FavoriteItem;
  depth: number;
  justDragged: { current: boolean };
  menu: ReactNode;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: f.id,
  });
  const path = favoritePath(f);
  const isActive = !!useMatch({ path, end: false });
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          ref={setNodeRef}
          {...attributes}
          {...listeners}
          // `attributes` makes it a "button" for dnd-kit; the link inside is what's focusable.
          role="presentation"
          tabIndex={-1}
          style={sortableStyle(transform, transition)}
          className={cn('group/favorite relative', isDragging && 'z-10 shadow-sm')}
        >
          <Link
            to={path}
            onClick={(e) => {
              if (justDragged.current) e.preventDefault();
            }}
            style={{ paddingLeft: 8 + depth * INDENT }}
            aria-current={isActive ? 'page' : undefined}
            className={cn(sidebarRowCls({ isActive }), 'pr-7', isDragging && 'bg-raised')}
          >
            <span className="flex min-w-0 items-center gap-2">
              <span className="flex size-3.5 shrink-0 items-center justify-center">
                <FavoriteIcon favorite={f} />
              </span>
              <span className="truncate">{f.name}</span>
            </span>
          </Link>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="Remove from favorites"
                onClick={onRemove}
                // A press here must not start a drag.
                onMouseDown={(e) => e.stopPropagation()}
                onTouchStart={(e) => e.stopPropagation()}
                onKeyDown={(e) => e.stopPropagation()}
                className="absolute top-1/2 right-1 -translate-y-1/2 text-muted-foreground opacity-0 group-focus-within/favorite:opacity-100 group-hover/favorite:opacity-100 focus-visible:opacity-100"
              >
                <X />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Remove from favorites</TooltipContent>
          </Tooltip>
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent>{menu}</ContextMenuContent>
    </ContextMenu>
  );
}

/** Linear's favorites folder: folder icon, name and caret; click folds it, right-click renames. */
function FolderRow({
  folder,
  open,
  renaming,
  justDragged,
  onToggle,
  onStartRename,
  onRename,
  onDelete,
}: {
  folder: FavoriteFolder;
  open: boolean;
  renaming: boolean;
  justDragged: { current: boolean };
  onToggle: () => void;
  onStartRename: () => void;
  onRename: (name: string) => void;
  onDelete: () => void;
}) {
  // No dragging while it's being named: the keyboard sensor would take the field's Space key.
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: folder.id,
    disabled: renaming,
  });
  const style = sortableStyle(transform, transition);
  // Rename starts once the menu has closed: its focus return would otherwise blur the new field.
  const renameNext = useRef(false);
  const FolderIcon = open ? FolderOpen : Folder;

  if (renaming) {
    return (
      <div ref={setNodeRef} style={style} className="flex h-7 items-center gap-2 pl-2">
        <FolderIcon className="size-3.5 shrink-0 text-muted-foreground" />
        <RenameField initial={folder.name} onDone={onRename} />
      </div>
    );
  }

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <Button
          ref={setNodeRef}
          variant="ghost"
          {...attributes}
          {...listeners}
          aria-expanded={open}
          onClick={() => {
            if (!justDragged.current) onToggle();
          }}
          style={style}
          className={cn(
            sidebarRowCls({ isActive: false }),
            'relative w-full justify-start font-normal aria-expanded:bg-transparent aria-expanded:text-muted-foreground aria-expanded:hover:bg-raised aria-expanded:hover:text-foreground dark:hover:bg-raised',
            isDragging && 'z-10 bg-raised shadow-sm',
          )}
        >
          <span className="flex min-w-0 items-center gap-2">
            <FolderIcon className="size-3.5 shrink-0" />
            <span className="truncate">{folder.name}</span>
            <ChevronDown
              aria-hidden
              className={cn('size-3 shrink-0 transition-transform', !open && '-rotate-90')}
            />
          </span>
        </Button>
      </ContextMenuTrigger>
      <ContextMenuContent
        onCloseAutoFocus={(e) => {
          if (!renameNext.current) return;
          e.preventDefault();
          renameNext.current = false;
          onStartRename();
        }}
      >
        <ContextMenuItem onSelect={() => (renameNext.current = true)}>
          <Pencil /> Rename folder
        </ContextMenuItem>
        <ContextMenuItem variant="destructive" onSelect={onDelete}>
          <Trash2 /> Delete folder
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** The folder's name, edited in place: Enter or leaving saves, Esc cancels. */
function RenameField({ initial, onDone }: { initial: string; onDone: (name: string) => void }) {
  const [value, setValue] = useState(initial);
  const input = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  // Safe to take focus on mount: the context menu that opens it skips its focus return
  // (`renameNext`), and "Create folder" leaves nothing to restore.
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  const finish = (name: string) => {
    if (done.current) return;
    done.current = true;
    onDone(name.trim());
  };
  return (
    <Input
      ref={input}
      aria-label="Folder name"
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => finish(value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') finish(value);
        else if (e.key === 'Escape') finish(initial);
      }}
      maxLength={100}
      className="h-6 min-w-0 flex-1 px-1.5 desk:text-sm"
    />
  );
}
