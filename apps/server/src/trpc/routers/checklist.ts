import { z } from 'zod';
import {
  addChecklistItem,
  checklistText,
  listChecklist,
  removeChecklistItems,
  setChecklistItemDone,
} from '../../services/checklist';
import { procedure, router } from '../trpc';

export const checklistRouter = router({
  list: procedure.query(() => listChecklist()),
  add: procedure
    .input(z.object({ id: z.uuid().optional(), text: checklistText }))
    .mutation(({ input }) => addChecklistItem(input)),
  setDone: procedure
    .input(z.object({ id: z.uuid(), done: z.boolean() }))
    .mutation(({ input }) => setChecklistItemDone(input.id, input.done)),
  remove: procedure
    .input(z.object({ ids: z.array(z.uuid()).max(1000) }))
    .mutation(({ input }) => removeChecklistItems(input.ids)),
});
