import { CalendarX2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from 'cn';

/**
 * The date at the end of an issue row. Overdue is red and has an icon too: the Console theme has one
 * color, so red alone would say nothing there.
 */
export function DueLabel({
  overdue,
  title,
  className,
  children,
}: {
  overdue: boolean;
  title?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        'flex shrink-0 items-center justify-end gap-1 text-xs tabular-nums',
        overdue ? 'text-destructive' : 'text-muted-foreground',
        className,
      )}
      title={overdue && title ? `Overdue: ${title}` : title}
    >
      {overdue && (
        <>
          <CalendarX2 className="size-3 shrink-0" aria-hidden />
          <span className="sr-only">Overdue</span>
        </>
      )}
      {children}
    </span>
  );
}
