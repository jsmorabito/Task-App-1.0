import { z } from 'zod';
import {
  addProjectIssue,
  createProject,
  deleteProject,
  getProject,
  listDeletedProjects,
  listNextActions,
  listProjects,
  purgeProject,
  restoreProject,
  updateProject,
} from '../../services/projects';
import {
  addProjectIssueInput,
  createProjectInput,
  listProjectsInput,
  projectRef,
  updateProjectInput,
} from '../../services/schemas';
import { adminProcedure, procedure, router } from '../trpc';

export const projectRouter = router({
  list: procedure.input(listProjectsInput.optional()).query(({ input }) => listProjects(input)),
  // Also a project in the trash, so its page can offer Restore (it carries `deletedAt`).
  get: procedure
    .input(z.object({ id: projectRef }))
    .query(({ input }) => getProject(input.id, { includeDeleted: true })),
  create: procedure.input(createProjectInput).mutation(({ input }) => createProject(input)),
  update: procedure
    .input(z.object({ id: projectRef, patch: updateProjectInput }))
    .mutation(({ input }) => updateProject(input.id, input.patch)),
  delete: procedure
    .input(z.object({ id: projectRef }))
    .mutation(({ ctx, input }) => deleteProject(input.id, ctx.actor)),
  trash: procedure.query(() => listDeletedProjects()),
  restore: procedure
    .input(z.object({ id: projectRef }))
    .mutation(({ ctx, input }) => restoreProject(input.id, ctx.actor)),
  purge: adminProcedure
    .input(z.object({ id: projectRef }))
    .mutation(({ input }) => purgeProject(input.id)),
  nextActions: procedure.query(() => listNextActions()),
  quickAdd: procedure
    .input(addProjectIssueInput)
    .mutation(({ ctx, input }) => addProjectIssue(input, ctx.actor)),
});
