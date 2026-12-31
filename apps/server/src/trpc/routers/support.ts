import { SUPPORT_MAX } from '@task-app/shared/support';
import { z } from 'zod';
import { sendSupport, supportInfo } from '../../services/support';
import { router, sessionProcedure } from '../trpc';

export const supportRouter = router({
  info: sessionProcedure.query(() => supportInfo()),
  send: sessionProcedure
    .input(z.object({ message: z.string().trim().min(1).max(SUPPORT_MAX) }))
    .mutation(({ ctx, input }) => sendSupport(ctx.person.id, input.message)),
});
