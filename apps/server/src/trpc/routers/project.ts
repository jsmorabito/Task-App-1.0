import { z } from 'zod';
import {
  createProject,
  deleteProject,
  getProject,
  listProjects,
  updateProject,
} from '../../services/projects';
import {
  createProjectInput,
  listProjectsInput,
  projectRef,
  updateProjectInput,
} from '../../services/schemas';
import { procedure, router } from '../trpc';

export const projectRouter = router({
  list: procedure.input(listProjectsInput.optional()).query(({ input }) => listProjects(input)),
  get: procedure.input(z.object({ id: projectRef })).query(({ input }) => getProject(input.id)),
  create: procedure.input(createProjectInput).mutation(({ input }) => createProject(input)),
  update: procedure
    .input(z.object({ id: projectRef, patch: updateProjectInput }))
    .mutation(({ input }) => updateProject(input.id, input.patch)),
  delete: procedure
    .input(z.object({ id: projectRef }))
    .mutation(({ input }) => deleteProject(input.id)),
});
