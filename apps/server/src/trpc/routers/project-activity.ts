import { z } from 'zod';
import {
  addProjectComment,
  deleteProjectComment,
  deleteProjectUpdate,
  getComposerContext,
  listProjectActivity,
  postProjectUpdate,
} from '../../services/project-activity';
import {
  addProjectCommentInput,
  postProjectUpdateInput,
  projectActivityRef,
  projectRef,
} from '../../services/schemas';
import { procedure, router } from '../trpc';

export const projectActivityRouter = router({
  list: procedure
    .input(z.object({ projectId: projectRef }))
    .query(({ ctx, input }) => listProjectActivity(input.projectId, ctx.actor)),
  composer: procedure
    .input(z.object({ projectId: projectRef }))
    .query(({ ctx, input }) => getComposerContext(input.projectId, ctx.actor)),
  addComment: procedure
    .input(addProjectCommentInput)
    .mutation(({ ctx, input }) => addProjectComment(input, ctx.actor)),
  postUpdate: procedure
    .input(postProjectUpdateInput)
    .mutation(({ ctx, input }) => postProjectUpdate(input, ctx.actor)),
  deleteComment: procedure
    .input(z.object({ id: projectActivityRef }))
    .mutation(({ ctx, input }) => deleteProjectComment(input.id, ctx.person)),
  deleteUpdate: procedure
    .input(z.object({ id: projectActivityRef }))
    .mutation(({ ctx, input }) => deleteProjectUpdate(input.id, ctx.person)),
});
