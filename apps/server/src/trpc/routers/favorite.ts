import { z } from 'zod';
import {
  addFavorite,
  arrangeFavorites,
  createFolder,
  deleteFolder,
  favoriteArrangement,
  favoriteTarget,
  folderName,
  listFavorites,
  moveFavorite,
  removeFavorite,
  renameFolder,
} from '../../services/favorites';
import { router, sessionProcedure as procedure } from '../trpc';

export const favoriteRouter = router({
  list: procedure.query(({ ctx }) => listFavorites(ctx.actor)),
  add: procedure.input(favoriteTarget).mutation(({ ctx, input }) => addFavorite(input, ctx.actor)),
  remove: procedure
    .input(favoriteTarget)
    .mutation(({ ctx, input }) => removeFavorite(input, ctx.actor)),
  arrange: procedure
    .input(z.object({ entries: favoriteArrangement }))
    .mutation(({ ctx, input }) => arrangeFavorites(input.entries, ctx.actor)),
  move: procedure
    .input(z.object({ id: z.uuid(), folderId: z.uuid().nullable() }))
    .mutation(({ ctx, input }) => moveFavorite(input.id, input.folderId, ctx.actor)),
  createFolder: procedure
    .input(z.object({ name: folderName }))
    .mutation(({ ctx, input }) => createFolder(input.name, ctx.actor)),
  renameFolder: procedure
    .input(z.object({ id: z.uuid(), name: folderName }))
    .mutation(({ ctx, input }) => renameFolder(input.id, input.name, ctx.actor)),
  deleteFolder: procedure
    .input(z.object({ id: z.uuid() }))
    .mutation(({ ctx, input }) => deleteFolder(input.id, ctx.actor)),
});
