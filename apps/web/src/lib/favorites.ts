import { useMutation, useQuery } from '@tanstack/react-query';
import { useTRPC, type RouterInputs } from './trpc';

type FavoriteKind = RouterInputs['favorite']['add']['kind'];

/** The sidebar's favorites and their folders (`lib/favoriteTree.ts` arranges them). */
export function useFavorites() {
  const trpc = useTRPC();
  return useQuery(trpc.favorite.list.queryOptions());
}

/**
 * Whether one issue/project/initiative/team (by uuid) is a favorite, and a toggle for it. The list
 * refreshes after any mutation (`main.tsx`), so the toggle needs no follow-up of its own — which also
 * makes it safe from a context menu that unmounts as soon as the item is picked.
 */
export function useFavoriteToggle(kind: FavoriteKind, id: string | undefined) {
  const trpc = useTRPC();
  const { data } = useFavorites();
  const favorited = !!id && !!data?.favorites.some((f) => f.kind === kind && f.targetId === id);
  const add = useMutation(
    trpc.favorite.add.mutationOptions({ meta: { errorToast: "Couldn't add to favorites" } }),
  );
  const remove = useMutation(
    trpc.favorite.remove.mutationOptions({
      meta: { errorToast: "Couldn't remove from favorites" },
    }),
  );
  return {
    favorited,
    label: favorited ? 'Remove from favorites' : 'Add to favorites',
    toggle: () => {
      if (!id) return;
      (favorited ? remove : add).mutate({ kind, id });
    },
  };
}
