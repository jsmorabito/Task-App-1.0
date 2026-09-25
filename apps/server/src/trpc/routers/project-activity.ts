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
    .query(({ input }) => listProjectActivity(input.projectId)),
  composer: procedure
    .input(z.object({ projectId: projectRef }))
    .query(({ input }) => getComposerContext(input.projectId)),
  addComment: procedure
    .input(addProjectCommentInput)
    .mutation(({ input }) => addProjectComment(input)),
  postUpdate: procedure
    .input(postProjectUpdateInput)
    .mutation(({ input }) => postProjectUpdate(input)),
  deleteComment: procedure
    .input(z.object({ id: projectActivityRef }))
    .mutation(({ input }) => deleteProjectComment(input.id)),
  deleteUpdate: procedure
    .input(z.object({ id: projectActivityRef }))
    .mutation(({ input }) => deleteProjectUpdate(input.id)),
});
