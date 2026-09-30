import { z } from 'zod';
import {
  addProjectToInitiative,
  createInitiative,
  deleteInitiative,
  getInitiative,
  listInitiativeLabels,
  listInitiatives,
  removeProjectFromInitiative,
  updateInitiative,
} from '../../services/initiatives';
import {
  createInitiativeInput,
  initiativeProjectInput,
  initiativeRef,
  listInitiativesInput,
  updateInitiativeInput,
} from '../../services/schemas';
import { procedure, router } from '../trpc';

export const initiativeRouter = router({
  list: procedure
    .input(listInitiativesInput.optional())
    .query(({ input }) => listInitiatives(input)),
  get: procedure
    .input(z.object({ id: initiativeRef }))
    .query(({ input }) => getInitiative(input.id)),
  create: procedure.input(createInitiativeInput).mutation(({ input }) => createInitiative(input)),
  update: procedure
    .input(z.object({ id: initiativeRef, patch: updateInitiativeInput }))
    .mutation(({ input }) => updateInitiative(input.id, input.patch)),
  delete: procedure
    .input(z.object({ id: initiativeRef }))
    .mutation(({ input }) => deleteInitiative(input.id)),
  addProject: procedure
    .input(initiativeProjectInput)
    .mutation(({ input }) => addProjectToInitiative(input)),
  removeProject: procedure
    .input(initiativeProjectInput)
    .mutation(({ input }) => removeProjectFromInitiative(input)),
  labels: procedure.query(() => listInitiativeLabels()),
});
