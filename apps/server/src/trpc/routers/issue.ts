import { z } from 'zod';
import {
  addComment,
  createIssue,
  deleteIssue,
  getIssue,
  listIssues,
  placeIssues,
  updateIssue,
} from '../../services/issues';
import {
  createIssueInput,
  issueRef,
  listIssuesInput,
  placeIssuesInput,
  updateIssueInput,
} from '../../services/schemas';
import { procedure, router } from '../trpc';

export const issueRouter = router({
  list: procedure.input(listIssuesInput).query(({ input }) => listIssues(input)),
  get: procedure.input(z.object({ ref: issueRef })).query(({ input }) => getIssue(input.ref)),
  create: procedure.input(createIssueInput).mutation(({ input }) => createIssue(input)),
  update: procedure
    .input(z.object({ ref: issueRef, patch: updateIssueInput }))
    .mutation(({ input }) => updateIssue(input.ref, input.patch)),
  place: procedure.input(placeIssuesInput).mutation(({ input }) => placeIssues(input)),
  delete: procedure
    .input(z.object({ ref: issueRef }))
    .mutation(({ input }) => deleteIssue(input.ref)),
  addComment: procedure
    .input(z.object({ ref: issueRef, body: z.string().trim().min(1) }))
    .mutation(({ input }) => addComment(input.ref, input.body)),
});
