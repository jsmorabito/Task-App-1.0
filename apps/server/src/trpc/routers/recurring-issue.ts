import { z } from 'zod';
import {
  createRecurringIssue,
  deleteRecurringIssue,
  listRecurringIssues,
  updateRecurringIssue,
} from '../../services/recurring-issues';
import {
  createRecurringIssueInput,
  recurringIssueRef,
  updateRecurringIssueInput,
} from '../../services/schemas';
import { procedure, router } from '../trpc';

export const recurringIssueRouter = router({
  list: procedure.query(() => listRecurringIssues()),
  create: procedure
    .input(createRecurringIssueInput)
    .mutation(({ ctx, input }) => createRecurringIssue(input, ctx.actor)),
  update: procedure
    .input(z.object({ id: recurringIssueRef, patch: updateRecurringIssueInput }))
    .mutation(({ ctx, input }) => updateRecurringIssue(input.id, input.patch, ctx.actor)),
  delete: procedure
    .input(z.object({ id: recurringIssueRef }))
    .mutation(({ input }) => deleteRecurringIssue(input.id)),
});
