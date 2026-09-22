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
    .query(({ input }) => listMilestones(input.projectId)),
  create: procedure.input(createMilestoneInput).mutation(({ input }) => createMilestone(input)),
  update: procedure
    .input(z.object({ id: milestoneRef, patch: updateMilestoneInput }))
    .mutation(({ input }) => updateMilestone(input.id, input.patch)),
  reorder: procedure
    .input(reorderMilestonesInput)
    .mutation(({ input }) => reorderMilestones(input)),
  delete: procedure
    .input(z.object({ id: milestoneRef }))
    .mutation(({ input }) => deleteMilestone(input.id)),
});
