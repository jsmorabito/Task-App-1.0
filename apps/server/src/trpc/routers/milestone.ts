import { z } from 'zod';
import {
  createMilestone,
  deleteMilestone,
  listMilestones,
  reorderMilestones,
  updateMilestone,
} from '../../services/milestones';
import {
  createMilestoneInput,
  milestoneRef,
  projectRef,
  reorderMilestonesInput,
  updateMilestoneInput,
} from '../../services/schemas';
import { procedure, router } from '../trpc';

export const milestoneRouter = router({
  list: procedure
    .input(z.object({ projectId: projectRef }))
    .query(({ ctx, input }) => listMilestones(input.projectId, ctx.actor)),
  create: procedure
    .input(createMilestoneInput)
    .mutation(({ ctx, input }) => createMilestone(input, ctx.actor)),
  update: procedure
    .input(z.object({ id: milestoneRef, patch: updateMilestoneInput }))
    .mutation(({ ctx, input }) => updateMilestone(input.id, input.patch, ctx.actor)),
  reorder: procedure
    .input(reorderMilestonesInput)
    .mutation(({ ctx, input }) => reorderMilestones(input, ctx.actor)),
  delete: procedure
    .input(z.object({ id: milestoneRef }))
    .mutation(({ ctx, input }) => deleteMilestone(input.id, ctx.actor)),
});
