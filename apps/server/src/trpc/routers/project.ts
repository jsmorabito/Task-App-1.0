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
  descriptionBase,
} from '../../services/schemas';
import { adminProcedure, procedure, router } from '../trpc';

export const projectRouter = router({
  list: procedure
    .input(listProjectsInput.optional())
    .query(({ ctx, input }) => listProjects(input ?? {}, ctx.actor)),
  // Also a project in the trash, so its page can offer Restore (it carries `deletedAt`).
  get: procedure
    .input(z.object({ id: projectRef }))
    .query(({ ctx, input }) => getProject(input.id, ctx.actor, { includeDeleted: true })),
  create: procedure
    .input(createProjectInput)
    .mutation(({ ctx, input }) => createProject(input, ctx.actor)),
  update: procedure
    .input(z.object({ id: projectRef, patch: updateProjectInput.extend(descriptionBase) }))
    .mutation(({ ctx, input }) => updateProject(input.id, input.patch, ctx.actor)),
  delete: procedure
    .input(z.object({ id: projectRef }))
    .mutation(({ ctx, input }) => deleteProject(input.id, ctx.actor)),
  trash: procedure.query(({ ctx }) => listDeletedProjects(ctx.actor)),
  restore: procedure
    .input(z.object({ id: projectRef }))
    .mutation(({ ctx, input }) => restoreProject(input.id, ctx.actor)),
  purge: adminProcedure
    .input(z.object({ id: projectRef }))
    .mutation(({ ctx, input }) => purgeProject(input.id, ctx.actor)),
  nextActions: procedure.query(({ ctx }) => listNextActions(ctx.actor)),
  quickAdd: procedure
    .input(addProjectIssueInput)
    .mutation(({ ctx, input }) => addProjectIssue(input, ctx.actor)),
});
