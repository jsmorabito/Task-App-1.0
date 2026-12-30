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
  list: procedure
    .input(listIssuesInput)
    .query(({ ctx, input }) => listIssuesWithBlocks(input, ctx.person.id)),
  // Also an issue in the trash, so its page can offer Restore (it carries `deletedAt`).
  get: procedure
    .input(z.object({ ref: issueRef }))
    .query(({ input }) => getIssue(input.ref, { includeDeleted: true })),
  create: procedure
    .input(createIssueInput)
    .mutation(({ ctx, input }) => createIssue(input, ctx.actor)),
  update: procedure
    .input(z.object({ ref: issueRef, patch: updateIssueInput }))
    .mutation(({ ctx, input }) => updateIssue(input.ref, input.patch, ctx.actor)),
  place: procedure
    .input(placeIssuesInput)
    .mutation(({ ctx, input }) => placeIssues(input, ctx.actor)),
  delete: procedure
    .input(z.object({ ref: issueRef }))
    .mutation(({ ctx, input }) => deleteIssue(input.ref, ctx.actor)),
  trash: procedure.query(() => listDeletedIssues()),
  restore: procedure
    .input(z.object({ ref: issueRef }))
    .mutation(({ ctx, input }) => restoreIssue(input.ref, ctx.actor)),
  purge: adminProcedure
    .input(z.object({ ref: issueRef }))
    .mutation(({ input }) => purgeIssue(input.ref)),
  addComment: procedure
    .input(z.object({ ref: issueRef, body: z.string().trim().min(1) }))
    .mutation(({ ctx, input }) => addComment(input.ref, input.body, ctx.actor)),
  addLink: procedure
    .input(addIssueResourceInput)
    .mutation(({ ctx, input }) => addIssueResource(input, ctx.actor)),
  updateLink: procedure
    .input(updateIssueResourceInput)
    .mutation(({ input }) => updateIssueResource(input)),
  removeLink: procedure
    .input(z.object({ id: z.uuid() }))
    .mutation(({ ctx, input }) => removeIssueResource(input.id, ctx.actor)),
  addRelation: procedure.input(addRelationInput).mutation(async ({ ctx, input }) => {
    await addRelation(input, ctx.actor);
  }),
  removeRelation: procedure.input(removeRelationInput).mutation(async ({ ctx, input }) => {
    await removeRelation(input, ctx.actor);
  }),
});
