import { z } from 'zod';
import {
  addChecklistItem,
  checklistText,
  listChecklist,
  removeChecklistItems,
  setChecklistItemDone,
} from '../../services/checklist';
import { router, sessionProcedure as procedure } from '../trpc';

export const checklistRouter = router({
  list: procedure.query(({ ctx }) => listChecklist(ctx.actor)),
  add: procedure
    .input(z.object({ id: z.uuid().optional(), text: checklistText }))
    .mutation(({ ctx, input }) => addChecklistItem(input, ctx.actor)),
  setDone: procedure
    .input(z.object({ id: z.uuid(), done: z.boolean() }))
    .mutation(({ ctx, input }) => setChecklistItemDone(input.id, input.done, ctx.actor)),
  remove: procedure
    .input(z.object({ ids: z.array(z.uuid()).max(1000) }))
    .mutation(({ ctx, input }) => removeChecklistItems(input.ids, ctx.actor)),
});
