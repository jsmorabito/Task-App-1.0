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
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { StarOff } from 'lucide-react';
import { useRef } from 'react';
import { Link, useMatch } from 'react-router';
import { cn } from 'cn';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { useFavorites } from '../lib/favorites';
import { useTRPC, useTRPCClient, type FavoriteItem } from '../lib/trpc';
import { InitiativeStatusIcon, ProjectStatusIcon, StatusIcon } from './Icons';
import { SidebarSection, sidebarRowCls } from './SidebarSection';
import { TeamIcon } from './TeamIcon';

function favoritePath(f: FavoriteItem) {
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

function FavoriteIcon({ favorite: f }: { favorite: FavoriteItem }) {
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

/**
 * Linear's Favorites: issues, projects, initiatives and teams the owner starred (from their "…" or
 * right-click menus). Hidden until there is one. Drag a row to reorder; right-click to remove.
 */
export function SidebarFavorites() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { data: favorites } = useFavorites();
  const listKey = trpc.favorite.list.queryKey();
  // A drag ends with a click on the row it was dropped on; that click must not navigate.
  const justDragged = useRef(false);
  const endDrag = () => setTimeout(() => (justDragged.current = false), 100);

  // Like the milestone reorder (`ProjectDetailPage`): quick successive drops are sent one after
  // another (`queue`), so the server applies them in order, and only the last one to settle rolls
  // back or refetches — an earlier one doing it would show an intermediate order, or undo a later
  // drop that is still queued. A failed burst rolls back to the order before the burst.
  const trpcClient = useTRPCClient();
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const beforeBurst = useRef<FavoriteItem[] | undefined>(undefined);
  const reorderKey = trpc.favorite.reorder.mutationKey();
  const isLastReorder = () => queryClient.isMutating({ mutationKey: reorderKey }) <= 1;
  const reorder = useMutation({
    ...trpc.favorite.reorder.mutationOptions({
      meta: { errorToast: "Couldn't reorder favorites", refreshFavorites: false },
      onMutate: async ({ ids }) => {
        await queryClient.cancelQueries({ queryKey: listKey });
        const previous = queryClient.getQueryData(listKey);
        if (isLastReorder()) beforeBurst.current = previous;
        const byId = new Map(previous?.map((f) => [f.id, f]));
        queryClient.setQueryData(
          listKey,
          ids.flatMap((id) => byId.get(id) ?? []),
        );
      },
      onError: () => {
        if (beforeBurst.current && isLastReorder()) {
          queryClient.setQueryData(listKey, beforeBurst.current);
        }
      },
      onSettled: () =>
        isLastReorder() ? queryClient.invalidateQueries({ queryKey: listKey }) : undefined,
    }),
    mutationFn: (input: { ids: string[] }) => {
      const request = queue.current
        .catch(() => {})
        .then(() => trpcClient.favorite.reorder.mutate(input));
      queue.current = request;
      return request;
    },
  });
  const remove = useMutation(
    trpc.favorite.remove.mutationOptions({
      meta: { errorToast: "Couldn't remove from favorites" },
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

  if (!favorites?.length) return null;

  return (
    <SidebarSection id="favorites" title="Favorites">
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        // Set from the start: the drop's click can arrive before `onDragEnd` runs.
        onDragStart={() => (justDragged.current = true)}
        onDragCancel={endDrag}
        onDragEnd={({ active, over }) => {
          endDrag();
          if (!over || active.id === over.id) return;
          const ids = favorites.map((f) => f.id);
          reorder.mutate({
            ids: arrayMove(ids, ids.indexOf(String(active.id)), ids.indexOf(String(over.id))),
          });
        }}
      >
        <SortableContext items={favorites} strategy={verticalListSortingStrategy}>
          {favorites.map((f) => (
            <FavoriteRow
              key={f.id}
              favorite={f}
              justDragged={justDragged}
              onRemove={() => remove.mutate({ kind: f.kind, id: f.targetId })}
            />
          ))}
        </SortableContext>
      </DndContext>
    </SidebarSection>
  );
}

function FavoriteRow({
  favorite: f,
  justDragged,
  onRemove,
}: {
  favorite: FavoriteItem;
  justDragged: { current: boolean };
  onRemove: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: f.id,
  });
  const path = favoritePath(f);
  const isActive = !!useMatch({ path, end: false });
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <Link
          ref={setNodeRef}
          to={path}
          {...attributes}
          {...listeners}
          // `attributes` makes it a "button" for dnd-kit; it is still a link.
          role="link"
          onClick={(e) => {
            if (justDragged.current) e.preventDefault();
          }}
          style={{
            transform: CSS.Translate.toString(transform && { ...transform, x: 0 }),
            transition,
          }}
          aria-current={isActive ? 'page' : undefined}
          // A string, not NavLink's function: `ContextMenuTrigger asChild` merges class names as
          // strings, and would stringify the function.
          className={cn(
            sidebarRowCls({ isActive }),
            'relative',
            isDragging && 'z-10 bg-raised shadow-sm',
          )}
        >
          <span className="flex min-w-0 items-center gap-2">
            <span className="flex size-3.5 shrink-0 items-center justify-center">
              <FavoriteIcon favorite={f} />
            </span>
            <span className="truncate">{f.name}</span>
          </span>
        </Link>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem onSelect={onRemove}>
          <StarOff /> Remove from favorites
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}
