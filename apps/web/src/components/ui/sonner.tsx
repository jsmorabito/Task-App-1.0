import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from 'lucide-react';
import type { CSSProperties } from 'react';
import { Toaster as Sonner, type ToasterProps } from 'sonner';
import { useResolvedTheme } from '../../lib/theme';
import { useIsPhone } from '../../lib/useViewport';

/**
 * shadcn/ui's `sonner` component, hand-written because the registry isn't reachable from every
 * machine. Two changes from upstream: the theme comes from `lib/theme.ts` (upstream uses
 * next-themes), and on phones toasts sit at the top, clear of the notch, because the bottom belongs
 * to the tab bar and the issue page's comment composer.
 */
function Toaster(props: ToasterProps) {
  const theme = useResolvedTheme();
  const phone = useIsPhone();
  return (
    <Sonner
      theme={theme}
      position={phone ? 'top-center' : 'bottom-right'}
      mobileOffset={{ top: 'calc(env(safe-area-inset-top) + 8px)', left: 16, right: 16 }}
      className="toaster group"
      icons={{
        success: <CircleCheckIcon className="size-4 text-completed" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="size-4 text-destructive" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      style={
        {
          '--normal-bg': 'var(--popover)',
          '--normal-text': 'var(--popover-foreground)',
          '--normal-border': 'var(--border)',
          '--border-radius': 'var(--radius)',
        } as CSSProperties
      }
      toastOptions={{
        classNames: {
          toast: 'font-sans! text-sm! gap-2.5!',
          title: 'font-medium!',
          description: 'text-muted-foreground!',
          actionButton: 'bg-primary! text-primary-foreground!',
        },
      }}
      {...props}
    />
  );
}

export { Toaster };
