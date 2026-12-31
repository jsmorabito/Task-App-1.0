import { z } from 'zod';
import {
  acceptIssueInput,
  declineIssueInput,
  issueRef,
  listTriageInput,
  routeIssueInput,
  snoozeIssueInput,
} from '../../services/schemas';
import {
  acceptIssue,
  declineIssue,
  disableTriage,
  disableWorkspaceTriage,
  enableTriage,
  enableWorkspaceTriage,
  getWorkspaceTriage,
  listTriage,
  routeIssue,
  snoozeIssue,
  triageCounts,
  unsnoozeIssue,
} from '../../services/triage';
import { dismissSuggestions, getSuggestions } from '../../services/triage-suggestions';
import { procedure, router } from '../trpc';

export const triageRouter = router({
  list: procedure.input(listTriageInput).query(({ ctx, input }) => listTriage(input, ctx.actor)),
  counts: procedure.query(({ ctx }) => triageCounts(ctx.actor)),
  accept: procedure
    .input(acceptIssueInput)
    .mutation(({ ctx, input: { ref, ...rest } }) => acceptIssue(ref, rest, ctx.actor)),
  decline: procedure
    .input(declineIssueInput)
    .mutation(({ ctx, input: { ref, ...rest } }) => declineIssue(ref, rest, ctx.actor)),
  route: procedure
    .input(routeIssueInput)
    .mutation(({ ctx, input: { ref, ...rest } }) => routeIssue(ref, rest, ctx.actor)),
  snooze: procedure
    .input(snoozeIssueInput)
    .mutation(({ ctx, input }) => snoozeIssue(input.ref, new Date(input.until), ctx.actor)),
  unsnooze: procedure
    .input(z.object({ ref: issueRef }))
    .mutation(({ ctx, input }) => unsnoozeIssue(input.ref, ctx.actor)),
  enable: procedure
    .input(z.object({ teamId: z.uuid() }))
    .mutation(({ ctx, input }) => enableTriage(input.teamId, ctx.actor)),
  disable: procedure
    .input(z.object({ teamId: z.uuid(), replacementStateId: z.uuid().optional() }))
    .mutation(({ ctx, input }) => disableTriage(input.teamId, input.replacementStateId, ctx.actor)),
  // Model-made suggestions for an issue in triage; computed on first request, then cached.
  suggestions: procedure
    .input(z.object({ ref: issueRef, refresh: z.boolean().optional() }))
    .query(({ ctx, input }) => getSuggestions(input.ref, ctx.actor, { refresh: input.refresh })),
  dismissSuggestions: procedure
    .input(z.object({ ref: issueRef }))
    .mutation(({ ctx, input }) => dismissSuggestions(input.ref, ctx.actor)),
  workspace: router({
    get: procedure.query(({ ctx }) => getWorkspaceTriage(ctx.actor)),
    enable: procedure
      .input(z.object({ key: z.string().optional() }))
      .mutation(({ ctx, input }) => enableWorkspaceTriage(input, ctx.actor)),
    disable: procedure.mutation(({ ctx }) => disableWorkspaceTriage(ctx.actor)),
  }),
});
