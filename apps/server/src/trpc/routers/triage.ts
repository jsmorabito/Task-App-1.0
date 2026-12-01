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
import { procedure, router } from '../trpc';

export const triageRouter = router({
  list: procedure.input(listTriageInput).query(({ input }) => listTriage(input)),
  counts: procedure.query(() => triageCounts()),
  accept: procedure
    .input(acceptIssueInput)
    .mutation(({ input: { ref, ...rest } }) => acceptIssue(ref, rest)),
  decline: procedure
    .input(declineIssueInput)
    .mutation(({ input: { ref, ...rest } }) => declineIssue(ref, rest)),
  route: procedure
    .input(routeIssueInput)
    .mutation(({ input: { ref, ...rest } }) => routeIssue(ref, rest)),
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
    .mutation(({ input }) => disableTriage(input.teamId, input.replacementStateId)),
  workspace: router({
    get: procedure.query(() => getWorkspaceTriage()),
    enable: procedure
      .input(z.object({ key: z.string().optional() }))
      .mutation(({ input }) => enableWorkspaceTriage(input)),
    disable: procedure.mutation(() => disableWorkspaceTriage()),
  }),
});
