import { SIDEBAR_ITEM_IDS, SIDEBAR_SHOW } from '@task-app/shared/sidebar';
import { z } from 'zod';
import { getSidebar, resetSidebar, saveSidebar } from '../../services/sidebar';
import { router, sessionProcedure as procedure } from '../trpc';

const entry = z.object({ id: z.enum(SIDEBAR_ITEM_IDS), show: z.enum(SIDEBAR_SHOW) });

/** The person's own arrangement; what is hidden still opens. */
export const sidebarRouter = router({
  get: procedure.query(({ ctx }) => getSidebar(ctx.person)),
  save: procedure
    .input(z.object({ items: z.array(entry).max(SIDEBAR_ITEM_IDS.length) }))
    .mutation(({ ctx, input }) => saveSidebar(input.items, ctx.actor)),
  reset: procedure.mutation(({ ctx }) => resetSidebar(ctx.actor)),
});
