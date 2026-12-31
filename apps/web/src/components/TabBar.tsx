import { cn } from 'cn';
import { PanelLeftOpen, Plus, X } from 'lucide-react';
import { useEffect, useRef, type KeyboardEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { modKeyLabel } from '../lib/useShortcut';
import { useTabs } from '../lib/tabs';

export function TabBar({
  sidebarCollapsed,
  onExpandSidebar,
}: {
  /** Shows a sidebar-expand icon at the left edge, like Linear's — only while collapsed; a pinned
   * sidebar has its own way to collapse, inside the sidebar itself. */
  sidebarCollapsed?: boolean;
  onExpandSidebar?: () => void;
}) {
  const { tabs, activeId, activateTab, closeTab, openTab } = useTabs();
  const tabRefs = useRef(new Map<string, HTMLDivElement>());

  // A plain mouse wheel moves the strip sideways, like a browser's (not React's `onWheel`: it is passive).
  const stripRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.shiftKey || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      if (strip.scrollWidth <= strip.clientWidth) return;
      e.preventDefault();
      // Some mice report lines, not pixels.
      strip.scrollLeft += e.deltaMode === WheelEvent.DOM_DELTA_LINE ? e.deltaY * 16 : e.deltaY;
    };
    strip.addEventListener('wheel', onWheel, { passive: false });
    return () => strip.removeEventListener('wheel', onWheel);
  }, []);

  // The strip has no scrollbar, so the tab in use must never be out of sight.
  useEffect(() => {
    tabRefs.current.get(activeId)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activeId, tabs.length]);

  // Roving tabindex, per the ARIA tablist pattern: only the active tab is a Tab stop; arrow keys
  // move focus (and switch) between the rest, instead of every open tab being its own stop.
  const onTabKeyDown = (e: KeyboardEvent<HTMLDivElement>, index: number) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      activateTab(tabs[index].id);
      return;
    }
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const nextIndex =
      e.key === 'ArrowLeft' ? Math.max(index - 1, 0) : Math.min(index + 1, tabs.length - 1);
    const next = tabs[nextIndex];
    if (!next) return;
    activateTab(next.id);
    tabRefs.current.get(next.id)?.focus();
  };

  return (
    <div
      data-folder-tabs
      className="flex h-9 shrink-0 items-end gap-1 border-b border-border bg-panel px-2 pt-1.5"
    >
      {sidebarCollapsed && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon-xs"
              onClick={onExpandSidebar}
              aria-label="Expand sidebar"
              className="mr-1 shrink-0 self-center text-muted-foreground"
            >
              <PanelLeftOpen />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">Expand sidebar ({modKeyLabel()}\)</TooltipContent>
        </Tooltip>
      )}
      {/* Only the tabs scroll: "+" stays in reach however many there are. */}
      <div
        ref={stripRef}
        role="tablist"
        aria-label="Open tabs"
        className="flex min-w-0 items-end gap-1 overflow-x-auto overflow-y-hidden [scrollbar-width:none]"
      >
        {tabs.map((tab, index) => {
          const active = tab.id === activeId;
          return (
            <Tooltip key={tab.id}>
              <TooltipTrigger asChild>
                <div
                  ref={(el) => {
                    if (el) tabRefs.current.set(tab.id, el);
                    else tabRefs.current.delete(tab.id);
                  }}
                  role="tab"
                  aria-selected={active}
                  tabIndex={active ? 0 : -1}
                  data-active={active}
                  onClick={() => activateTab(tab.id)}
                  onKeyDown={(e) => onTabKeyDown(e, index)}
                  onAuxClick={(e) => {
                    if (e.button === 1) {
                      e.preventDefault();
                      closeTab(tab.id);
                    }
                  }}
                  className={cn(
                    'group flex h-7 max-w-48 min-w-20 shrink cursor-pointer items-center gap-1.5 rounded-t-md px-2.5 text-sm text-muted-foreground outline-hidden',
                    'hover:bg-raised hover:text-foreground',
                    'data-active:bg-background data-active:text-foreground data-active:hover:bg-background',
                  )}
                >
                  <span className="min-w-0 flex-1 truncate">{tab.title}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    onClick={(e) => {
                      e.stopPropagation();
                      closeTab(tab.id);
                    }}
                    aria-label={`Close ${tab.title}`}
                    className={cn(
                      'shrink-0 opacity-0 group-hover:opacity-100',
                      active && 'opacity-100',
                    )}
                  >
                    <X size={12} />
                  </Button>
                </div>
              </TooltipTrigger>
              <TooltipContent side="bottom">{tab.title}</TooltipContent>
            </Tooltip>
          );
        })}
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        onClick={() => openTab('/')}
        aria-label="New tab"
        className="shrink-0 self-center"
      >
        <Plus size={14} />
      </Button>
    </div>
  );
}
