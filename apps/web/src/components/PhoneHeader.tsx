import { cn } from 'cn';
import { ChevronLeft } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';

/**
 * The round, 44px icon button of the phone detail pages (back, "…"), after Linear's iOS app.
 * Forwards its props and ref, so it can be a `DropdownMenuTrigger asChild`.
 */
export function RoundButton({ className, ...props }: ComponentProps<typeof Button>) {
  return (
    <Button
      variant="secondary"
      size="icon"
      className={cn("size-11 rounded-full [&_svg:not([class*='size-'])]:size-6", className)}
      {...props}
    />
  );
}

/**
 * The sticky top bar of a phone detail page: a round back button, and `children` (a "…" menu) on
 * the right. Back goes back in history, or to `fallback` when this is the session's first entry
 * (a shared link, a reload), where there is nothing to go back to.
 */
export function PhoneHeader({ fallback, children }: { fallback: string; children?: ReactNode }) {
  const navigate = useNavigate();
  const location = useLocation();
  const back = () => (location.key === 'default' ? navigate(fallback) : navigate(-1));
  return (
    <header className="sticky top-0 z-10 flex items-center justify-between bg-background/80 px-4 pt-3 pb-2 backdrop-blur-xl">
      <RoundButton onClick={back} aria-label="Back">
        <ChevronLeft />
      </RoundButton>
      {children}
    </header>
  );
}
