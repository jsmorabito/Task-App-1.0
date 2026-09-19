import { z } from 'zod';
import {
  addComment,
  createIssue,
  deleteIssue,
  getIssue,
  listIssues,
  updateIssue,
} from '../../services/issues';
import {
  createIssueInput,
  issueRef,
  listIssuesInput,
  updateIssueInput,
} from '../../services/schemas';
import { publicProcedure, router } from '../trpc';

export const issueRouter = router({
  list: publicProcedure.input(listIssuesInput).query(({ input }) => listIssues(input)),
  get: publicProcedure.input(z.object({ ref: issueRef })).query(({ input }) => getIssue(input.ref)),
  create: publicProcedure.input(createIssueInput).mutation(({ input }) => createIssue(input)),
  update: publicProcedure
    .input(z.object({ ref: issueRef, patch: updateIssueInput }))
    .mutation(({ input }) => updateIssue(input.ref, input.patch)),
  delete: publicProcedure
    .input(z.object({ ref: issueRef }))
    .mutation(({ input }) => deleteIssue(input.ref)),
  addComment: publicProcedure
    .input(z.object({ ref: issueRef, body: z.string().trim().min(1) }))
    .mutation(({ input }) => addComment(input.ref, input.body)),
});
