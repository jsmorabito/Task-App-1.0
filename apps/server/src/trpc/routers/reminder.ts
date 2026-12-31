import { z } from 'zod';
import { clearReminder, setReminder } from '../../services/reminders';
import { issueRef, setReminderInput } from '../../services/schemas';
import { router, sessionProcedure as procedure } from '../trpc';

export const reminderRouter = router({
  set: procedure
    .input(setReminderInput)
    .mutation(({ ctx, input }) => setReminder(input.ref, new Date(input.remindAt), ctx.actor)),
  clear: procedure
    .input(z.object({ ref: issueRef }))
    .mutation(({ ctx, input }) => clearReminder(input.ref, ctx.actor)),
});
