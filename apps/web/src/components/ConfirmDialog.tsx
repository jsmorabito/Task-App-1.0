import { useRef, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';

/**
 * The app's confirmation dialog: a title, what will happen, Cancel and a destructive action that
 * has focus, so Enter confirms and Esc cancels. Use it instead of `window.confirm()`. Opening it
 * from a menu item must happen in the menu's `onCloseAutoFocus` (the menu's focus return would
 * otherwise close it straight away).
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = 'Delete',
  pending,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description: ReactNode;
  confirmLabel?: string;
  pending?: boolean;
  onConfirm: () => void;
}) {
  const confirmRef = useRef<HTMLButtonElement>(null);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="gap-3 sm:max-w-md"
        // Radix focuses the first button (Cancel); the action is what they came for.
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          confirmRef.current?.focus();
        }}
      >
        <DialogTitle className="text-sm leading-normal font-semibold">{title}</DialogTitle>
        <DialogDescription className="leading-relaxed">{description}</DialogDescription>
        <div className="mt-2 flex justify-end gap-2">
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <Button
            ref={confirmRef}
            variant="destructive-solid"
            disabled={pending}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
