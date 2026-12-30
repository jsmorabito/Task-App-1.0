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
  list: procedure.input(listTriageInput).query(({ input }) => listTriage(input)),
  counts: procedure.query(() => triageCounts()),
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
    .mutation(({ input }) => snoozeIssue(input.ref, new Date(input.until))),
  unsnooze: procedure
    .input(z.object({ ref: issueRef }))
    .mutation(({ input }) => unsnoozeIssue(input.ref)),
  enable: procedure
    .input(z.object({ teamId: z.uuid() }))
    .mutation(({ input }) => enableTriage(input.teamId)),
  disable: procedure
    .input(z.object({ teamId: z.uuid(), replacementStateId: z.uuid().optional() }))
    .mutation(({ ctx, input }) => disableTriage(input.teamId, input.replacementStateId, ctx.actor)),
  // Model-made suggestions for an issue in triage; computed on first request, then cached.
  suggestions: procedure
    .input(z.object({ ref: issueRef, refresh: z.boolean().optional() }))
    .query(({ input }) => getSuggestions(input.ref, { refresh: input.refresh })),
  dismissSuggestions: procedure
    .input(z.object({ ref: issueRef }))
    .mutation(({ input }) => dismissSuggestions(input.ref)),
  workspace: router({
    get: procedure.query(() => getWorkspaceTriage()),
    enable: procedure
      .input(z.object({ key: z.string().optional() }))
      .mutation(({ input }) => enableWorkspaceTriage(input)),
    disable: procedure.mutation(({ ctx }) => disableWorkspaceTriage(ctx.actor)),
  }),
});
