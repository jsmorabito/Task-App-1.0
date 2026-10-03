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
import { procedure, router } from '../trpc';

export const favoriteRouter = router({
  list: procedure.query(() => listFavorites()),
  add: procedure.input(favoriteTarget).mutation(({ input }) => addFavorite(input)),
  remove: procedure.input(favoriteTarget).mutation(({ input }) => removeFavorite(input)),
  arrange: procedure
    .input(z.object({ entries: favoriteArrangement }))
    .mutation(({ input }) => arrangeFavorites(input.entries)),
  move: procedure
    .input(z.object({ id: z.uuid(), folderId: z.uuid().nullable() }))
    .mutation(({ input }) => moveFavorite(input.id, input.folderId)),
  createFolder: procedure
    .input(z.object({ name: folderName }))
    .mutation(({ input }) => createFolder(input.name)),
  renameFolder: procedure
    .input(z.object({ id: z.uuid(), name: folderName }))
    .mutation(({ input }) => renameFolder(input.id, input.name)),
  deleteFolder: procedure
    .input(z.object({ id: z.uuid() }))
    .mutation(({ input }) => deleteFolder(input.id)),
});
