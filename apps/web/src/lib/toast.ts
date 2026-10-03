import { toast } from 'sonner';

/**
 * Toasts (sonner, mounted once in `main.tsx` as `components/ui/sonner.tsx`). Import `toast` from
 * here or from 'sonner' directly: `toast.success('Reminder set', { description })`,
 * `toast('Archived', { action: { label: 'Undo', onClick } })`, `toast.error(…)`.
 *
 * Failed mutations toast on their own (`MutationCache.onError` in `main.tsx`). A mutation says how
 * through its `meta`: `errorToast: 'Couldn't update issue'` sets the title (the error's message is
 * the description), and `errorToast: false` opts out — for forms, which show the error next to
 * the field they're about.
 */
export { toast };

export type MutationMeta = {
  /** The failure toast's title, or `false` for none (the mutation shows its own error). */
  errorToast?: string | false;
  /** `false`: don't refresh the sidebar's favorites when it settles (`main.tsx`); it does so itself. */
  refreshFavorites?: false;
};

declare module '@tanstack/react-query' {
  interface Register {
    mutationMeta: MutationMeta;
  }
}

export function toastMutationError(error: unknown, meta: MutationMeta | undefined) {
  if (meta?.errorToast === false) return;
  const message = error instanceof Error ? error.message : String(error);
  toast.error(meta?.errorToast ?? "Couldn't save the change", { description: message });
}
