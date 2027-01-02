import { ChevronDown } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { cn } from 'cn';
import { Button } from '@/components/ui/button';

/** A sidebar row (NavLink `className`): 28px, the current page tinted and marked, so it isn't mistaken for the hovered one. */
export const sidebarRowCls = ({ isActive }: { isActive: boolean }) =>
  `flex h-7 items-center justify-between gap-2 rounded-md px-2 text-sm ${
    isActive
      ? 'relative bg-primary/8 text-foreground after:absolute after:inset-y-1.5 after:left-0 after:w-0.5 after:rounded-full after:bg-primary'
      : 'text-muted-foreground hover:bg-raised hover:text-foreground'
  }`;

/** Whether a sidebar section is folded shut, per browser (`sidebar-<id>-collapsed`). */
function useSectionCollapsed(id: string) {
  const key = `sidebar-${id}-collapsed`;
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(key) === '1';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      if (collapsed) localStorage.setItem(key, '1');
      else localStorage.removeItem(key);
    } catch {
      // Unavailable (private mode): the section just won't stay folded across reloads.
    }
  }, [key, collapsed]);
  return [collapsed, setCollapsed] as const;
}

/**
 * A titled sidebar group that folds shut: the whole header toggles it, and `actions` (small icon buttons) sit at its right edge.
 */
export function SidebarSection({
  id,
  title,
  actions,
  children,
}: {
  id: string;
  title: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const [collapsed, setCollapsed] = useSectionCollapsed(id);
  const contentId = `sidebar-section-${id}`;
  return (
    <div className="flex flex-col gap-0.5">
      <div className="group/section flex h-7 items-center rounded-md pr-0.5 hover:bg-raised">
        <Button
          variant="ghost"
          size="xs"
          aria-expanded={!collapsed}
          aria-controls={contentId}
          onClick={() => setCollapsed((c) => !c)}
          className="h-7 flex-1 justify-start gap-1 px-2 text-xs font-medium text-muted-foreground hover:bg-transparent hover:text-foreground aria-expanded:bg-transparent aria-expanded:text-muted-foreground aria-expanded:hover:text-foreground dark:hover:bg-transparent"
        >
          {title}
          <ChevronDown
            className={cn('size-3 transition-transform', collapsed && '-rotate-90')}
            aria-hidden
          />
        </Button>
        {actions && (
          // Shown on hover, and whenever one of them has focus.
          <div className="flex items-center opacity-0 group-hover/section:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100">
            {actions}
          </div>
        )}
      </div>
      {!collapsed && (
        <nav id={contentId} aria-label={title} className="flex flex-col gap-0.5">
          {children}
        </nav>
      )}
    </div>
  );
}
