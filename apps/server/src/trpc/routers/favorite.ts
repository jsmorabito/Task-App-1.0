import { z } from 'zod';
import {
  addFavorite,
  favoriteTarget,
  listFavorites,
  removeFavorite,
  reorderFavorites,
} from '../../services/favorites';
import { procedure, router } from '../trpc';

export const favoriteRouter = router({
  list: procedure.query(() => listFavorites()),
  add: procedure.input(favoriteTarget).mutation(({ input }) => addFavorite(input)),
  remove: procedure.input(favoriteTarget).mutation(({ input }) => removeFavorite(input)),
  reorder: procedure
    .input(z.object({ ids: z.array(z.uuid()) }))
    .mutation(({ input }) => reorderFavorites(input.ids)),
});
