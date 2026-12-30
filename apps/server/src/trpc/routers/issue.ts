import { z } from 'zod';
import {
  addComment,
  createIssue,
  deleteIssue,
  getIssue,
  listDeletedIssues,
  listIssuesWithBlocks,
  placeIssues,
  purgeIssue,
  restoreIssue,
  updateIssue,
} from '../../services/issues';
import {
  addIssueResource,
  removeIssueResource,
  updateIssueResource,
} from '../../services/issue-resources';
import { addRelation, removeRelation } from '../../services/relations';
import {
  addIssueResourceInput,
  addRelationInput,
  createIssueInput,
  issueRef,
  listIssuesInput,
  placeIssuesInput,
  removeRelationInput,
  updateIssueInput,
  updateIssueResourceInput,
} from '../../services/schemas';
import { adminProcedure, procedure, router } from '../trpc';

export const issueRouter = router({
  list: procedure.input(listIssuesInput).query(({ input }) => listIssuesWithBlocks(input)),
  // Also an issue in the trash, so its page can offer Restore (it carries `deletedAt`).
  get: procedure
    .input(z.object({ ref: issueRef }))
    .query(({ input }) => getIssue(input.ref, { includeDeleted: true })),
  create: procedure.input(createIssueInput).mutation(({ input }) => createIssue(input)),
  update: procedure
    .input(z.object({ ref: issueRef, patch: updateIssueInput }))
    .mutation(({ input }) => updateIssue(input.ref, input.patch)),
  place: procedure.input(placeIssuesInput).mutation(({ input }) => placeIssues(input)),
  delete: procedure
    .input(z.object({ ref: issueRef }))
    .mutation(({ input }) => deleteIssue(input.ref)),
  trash: procedure.query(() => listDeletedIssues()),
  restore: procedure
    .input(z.object({ ref: issueRef }))
    .mutation(({ input }) => restoreIssue(input.ref)),
  purge: adminProcedure
    .input(z.object({ ref: issueRef }))
    .mutation(({ input }) => purgeIssue(input.ref)),
  addComment: procedure
    .input(z.object({ ref: issueRef, body: z.string().trim().min(1) }))
    .mutation(({ input }) => addComment(input.ref, input.body)),
  addLink: procedure.input(addIssueResourceInput).mutation(({ input }) => addIssueResource(input)),
  updateLink: procedure
    .input(updateIssueResourceInput)
    .mutation(({ input }) => updateIssueResource(input)),
  removeLink: procedure
    .input(z.object({ id: z.uuid() }))
    .mutation(({ input }) => removeIssueResource(input.id)),
  addRelation: procedure.input(addRelationInput).mutation(async ({ input }) => {
    await addRelation(input);
  }),
  removeRelation: procedure.input(removeRelationInput).mutation(async ({ input }) => {
    await removeRelation(input);
  }),
});
