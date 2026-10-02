import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTRPC } from './trpc';

/**
 * `issue.place` for a date view showing `issue.list(listInput)`. A drop only changes due dates and
 * order, so the cache is updated first (the card lands instantly) and rolled back if the server
 * rejects it.
 */
export function usePlaceIssues(listInput: { teamKey?: string; limit: number }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const listKey = trpc.issue.list.queryKey(listInput);
  return useMutation(
    trpc.issue.place.mutationOptions({
      meta: { errorToast: "Couldn't move the card" },
      onMutate: async ({ dueDate, ids }) => {
        await queryClient.cancelQueries({ queryKey: listKey });
        const previous = queryClient.getQueryData(listKey);
        const position = new Map(ids.map((id, i) => [id, i + 1]));
        queryClient.setQueryData(listKey, (old) =>
          old?.map((i) => {
            const sortOrder = position.get(i.id);
            return sortOrder === undefined ? i : { ...i, dueDate, sortOrder };
          }),
        );
        return { previous };
      },
      onError: (_err, _vars, ctx) => {
        if (ctx?.previous) queryClient.setQueryData(listKey, ctx.previous);
      },
      onSettled: () => queryClient.invalidateQueries(trpc.issue.pathFilter()),
    }),
  );
}
