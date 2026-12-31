import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

/** A page with nothing in it yet: what it is for, and the first step. */
export function EmptyState({
  icon: Icon,
  title,
  children,
  actions,
}: {
  icon: LucideIcon;
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 pt-[16vh] pb-10 text-center text-muted-foreground">
      <Icon className="size-8" strokeWidth={1.5} aria-hidden />
      <h2 className="text-base font-medium text-foreground desk:text-sm">{title}</h2>
      {children && <p className="max-w-80 text-sm">{children}</p>}
      {actions && <div className="mt-2 flex flex-wrap justify-center gap-2">{actions}</div>}
    </div>
  );
}
