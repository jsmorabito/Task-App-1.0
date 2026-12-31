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
  descriptionBase,
} from '../../services/schemas';
import { adminProcedure, procedure, router } from '../trpc';

export const initiativeRouter = router({
  list: procedure
    .input(listInitiativesInput.optional())
    .query(({ ctx, input }) => listInitiatives(input ?? {}, ctx.actor)),
  get: procedure
    .input(z.object({ id: initiativeRef }))
    .query(({ ctx, input }) => getInitiative(input.id, ctx.actor)),
  create: procedure
    .input(createInitiativeInput)
    .mutation(({ ctx, input }) => createInitiative(input, ctx.actor)),
  update: procedure
    .input(z.object({ id: initiativeRef, patch: updateInitiativeInput.extend(descriptionBase) }))
    .mutation(({ ctx, input }) => updateInitiative(input.id, input.patch, ctx.actor)),
  // Permanent (initiatives have no trash), so an admin's call.
  delete: adminProcedure
    .input(z.object({ id: initiativeRef }))
    .mutation(({ ctx, input }) => deleteInitiative(input.id, ctx.actor)),
  addProject: procedure
    .input(initiativeProjectInput)
    .mutation(({ ctx, input }) => addProjectToInitiative(input, ctx.actor)),
  removeProject: procedure
    .input(initiativeProjectInput)
    .mutation(({ ctx, input }) => removeProjectFromInitiative(input, ctx.actor)),
  labels: procedure.query(({ ctx }) => listInitiativeLabels(ctx.actor)),
});
