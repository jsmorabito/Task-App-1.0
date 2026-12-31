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
import { useQuery } from '@tanstack/react-query';
import type { SidebarGroup, SidebarShow } from '@task-app/shared/sidebar';
import { ChevronDown, Ellipsis, GripVertical, SlidersHorizontal } from 'lucide-react';
import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { cn } from 'cn';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { agentPanel } from '../lib/agentPanel';
import { NAV_SPRITES } from '../lib/pixelArt';
import { useArrangeSidebar, useSidebarPages, type SidebarPage } from '../lib/sidebar';
import { useTRPC } from '../lib/trpc';
import { PixelSprite, usePixelArt } from './PixelSprite';
import { SidebarNavLink } from './SidebarContextMenu';
import { sidebarRowCls } from './SidebarSection';

const SHOW_LABEL: Record<SidebarShow, string> = {
  always: 'Always show',
  badged: 'Show when badged',
  never: "Don't show",
};

const GROUPS: { id: SidebarGroup; label: string }[] = [
  { id: 'personal', label: 'Personal' },
  { id: 'workspace', label: 'Workspace' },
];

/** lucide normally, pixel art under the Humongous theme. */
function PageIcon({ page: { icon: Icon, pixel } }: { page: SidebarPage }) {
  return usePixelArt() ? <PixelSprite sprite={NAV_SPRITES[pixel]} /> : <Icon size={13} />;
}

/** One group of the sidebar's pages, in the person's order. */
export function SidebarPages({
  group,
  onCustomize,
}: {
  group: SidebarGroup;
  onCustomize: () => void;
}) {
  const pages = useSidebarPages()?.filter((page) => page.group === group && page.visible);
  const { setShow } = useArrangeSidebar();
  return pages?.map((page) => {
    const label = (
      <span className="flex items-center gap-2">
        <PageIcon page={page} /> {page.label}
      </span>
    );
    if (page.to === null) {
      return (
        <Button
          key={page.id}
          variant="ghost"
          onClick={agentPanel.toggle}
          className={cn(sidebarRowCls({ isActive: false }), 'justify-start font-normal')}
        >
          {label}
        </Button>
      );
    }
    return (
      <SidebarNavLink
        key={page.id}
        to={page.to}
        // Their sub-pages have a row of their own, or belong to another page.
        end={page.id === 'all-issues' || page.id === 'projects'}
        onHide={() => setShow(page.id, 'never')}
        onCustomize={onCustomize}
      >
        {label}
        {page.count > 0 && (
          <span className="text-xs text-muted-foreground tabular-nums">{page.count}</span>
        )}
      </SidebarNavLink>
    );
  });
}

/** Pages as menu items; the agent opens its panel. */
export function PageMenuItems({ pages }: { pages: SidebarPage[] }) {
  return pages.map((page) =>
    page.to === null ? (
      <DropdownMenuItem key={page.id} onSelect={agentPanel.open}>
        <page.icon /> {page.label}
      </DropdownMenuItem>
    ) : (
      <DropdownMenuItem key={page.id} asChild>
        <Link to={page.to}>
          <page.icon /> {page.label}
        </Link>
      </DropdownMenuItem>
    ),
  );
}

/** Linear's "More": what isn't in the sidebar, and the way to change that. */
export function SidebarMore({ onCustomize }: { onCustomize: () => void }) {
  const hidden = useSidebarPages()?.filter((page) => !page.visible) ?? [];
  // The dialog opens once the menu has closed: its focus return would otherwise dismiss it.
  const customizing = useRef(false);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          className={cn(sidebarRowCls({ isActive: false }), 'justify-start font-normal')}
        >
          <Ellipsis className="size-[13px]" /> More
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="min-w-48"
        onCloseAutoFocus={(e) => {
          if (!customizing.current) return;
          e.preventDefault();
          customizing.current = false;
          onCustomize();
        }}
      >
        <PageMenuItems pages={hidden} />
        {hidden.length > 0 && <DropdownMenuSeparator />}
        <DropdownMenuItem onSelect={() => (customizing.current = true)}>
          <SlidersHorizontal /> Customize sidebar…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Linear's "Customize sidebar": which pages show, and in what order. Every change saves at once. */
export function CustomizeSidebarDialog({ onClose }: { onClose: () => void }) {
  const trpc = useTRPC();
  const pages = useSidebarPages() ?? [];
  const { data } = useQuery(trpc.sidebar.get.queryOptions());
  const { setShow, move, reset, resetting } = useArrangeSidebar();
  const [dragging, setDragging] = useState(false);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="max-h-[85vh] overflow-y-auto sm:max-w-md"
        // Esc puts back the row being moved, not the dialog away.
        onEscapeKeyDown={(e) => dragging && e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>Customize sidebar</DialogTitle>
          <DialogDescription>
            Only your own sidebar changes. Pages you don't show stay under More.
          </DialogDescription>
        </DialogHeader>
        {GROUPS.map(({ id, label }) => {
          const rows = pages.filter((page) => page.group === id);
          return (
            <section key={id} aria-label={label}>
              <h3 className="mb-1.5 text-sm font-medium">{label}</h3>
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragStart={() => setDragging(true)}
                onDragCancel={() => setDragging(false)}
                onDragEnd={({ active, over }) => {
                  setDragging(false);
                  if (over && over.id !== active.id)
                    move(active.id as SidebarPage['id'], over.id as SidebarPage['id']);
                }}
              >
                <SortableContext items={rows} strategy={verticalListSortingStrategy}>
                  <ul className="rounded-lg border border-border bg-panel py-1">
                    {rows.map((page) => (
                      <PageRow
                        key={page.id}
                        page={page}
                        disabled={resetting}
                        onShow={(show) => setShow(page.id, show)}
                      />
                    ))}
                  </ul>
                </SortableContext>
              </DndContext>
            </section>
          );
        })}
        <DialogFooter className="sm:justify-between">
          <Button variant="ghost" onClick={reset} disabled={resetting || !data?.customized}>
            Reset to default
          </Button>
          <Button onClick={onClose}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PageRow({
  page,
  disabled,
  onShow,
}: {
  page: SidebarPage;
  disabled: boolean;
  onShow: (show: SidebarShow) => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: page.id, disabled });
  const options: SidebarShow[] = page.badge ? ['always', 'badged', 'never'] : ['always', 'never'];
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(
        'flex h-9 items-center gap-1 rounded-md bg-panel pr-1.5 pl-1 phone:h-11',
        isDragging && 'relative z-10 shadow-md',
      )}
    >
      <Button
        ref={setActivatorNodeRef}
        variant="ghost"
        size="icon-xs"
        aria-label={`Move ${page.label}`}
        className="cursor-grab touch-none text-muted-foreground"
        {...attributes}
        {...listeners}
      >
        <GripVertical />
      </Button>
      <span
        className={cn(
          'flex min-w-0 flex-1 items-center gap-2',
          page.show === 'never' && 'text-muted-foreground',
        )}
      >
        <PageIcon page={page} />
        <span className="truncate">{page.label}</span>
      </span>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            disabled={disabled}
            aria-label={`${page.label}: ${SHOW_LABEL[page.show]}`}
            className={cn('font-normal', page.show === 'never' && 'text-muted-foreground')}
          >
            {SHOW_LABEL[page.show]} <ChevronDown />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-44">
          <DropdownMenuRadioGroup
            value={page.show}
            onValueChange={(show) => onShow(show as SidebarShow)}
          >
            {options.map((show) => (
              <DropdownMenuRadioItem key={show} value={show}>
                {SHOW_LABEL[show]}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}
