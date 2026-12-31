import { z } from 'zod';
import { db } from '../../db';
import {
  createLabel,
  deleteLabel,
  listLabelsFor,
  listTeamLabels,
  updateLabel,
} from '../../services/labels';
import { createTeam, listTeams, updateTeam } from '../../services/teams';
import {
  createState,
  deleteState,
  listStates,
  reorderStates,
  STATE_TYPES,
  stateIssueCounts,
  updateState,
} from '../../services/workflow-states';
import { procedure, router } from '../trpc';

export const teamRouter = router({
  list: procedure.query(({ ctx }) => listTeams(ctx.actor)),
  create: procedure
    .input(
      z.object({
        key: z.string(),
        name: z.string().trim().min(1),
        icon: z.string().nullish(),
        parentId: z.uuid().nullish(),
      }),
    )
    .mutation(({ ctx, input }) => createTeam(input, ctx.actor)),
  update: procedure
    .input(
      z.object({
        id: z.uuid(),
        name: z.string().trim().min(1).max(100).optional(),
        key: z.string().optional(),
        icon: z.string().nullish(),
        parentId: z.uuid().nullable().optional(),
      }),
    )
    .mutation(({ ctx, input }) => updateTeam(input, ctx.actor)),
});

export const stateRouter = router({
  list: procedure
    .input(z.object({ teamId: z.uuid() }))
    .query(({ ctx, input }) => listStates(input.teamId, ctx.actor)),
  // Live issues per status, for team settings (kept out of `list`, which every status picker reads).
  issueCounts: procedure
    .input(z.object({ teamId: z.uuid() }))
    .query(({ ctx, input }) => stateIssueCounts(input.teamId, ctx.actor)),
  create: procedure
    .input(z.object({ teamId: z.uuid(), name: z.string(), type: z.enum(STATE_TYPES) }))
    .mutation(({ ctx, input }) => createState(input, ctx.actor)),
  update: procedure
    .input(z.object({ id: z.uuid(), name: z.string() }))
    .mutation(({ ctx, input }) => updateState(input, ctx.actor)),
  reorder: procedure
    .input(z.object({ teamId: z.uuid(), ids: z.array(z.uuid()) }))
    .mutation(({ ctx, input }) => reorderStates(input, ctx.actor)),
  delete: procedure
    .input(z.object({ id: z.uuid(), replacementId: z.uuid() }))
    .mutation(({ ctx, input }) => deleteState(input, ctx.actor)),
});

export const labelRouter = router({
  // The labels offered to the team's issues: its own and its ancestors', then other teams'.
  list: procedure
    .input(z.object({ teamId: z.uuid() }))
    .query(({ ctx, input }) => listLabelsFor(db, input.teamId, ctx.actor)),
  // Team settings: the team's own labels and groups, with issue counts.
  forTeam: procedure
    .input(z.object({ teamId: z.uuid() }))
    .query(({ ctx, input }) => listTeamLabels(input.teamId, ctx.actor)),
  create: procedure
    .input(
      z.object({
        teamId: z.uuid(),
        name: z.string(),
        color: z.string().optional(),
        description: z.string().nullish(),
        isGroup: z.boolean().optional(),
        parentId: z.uuid().nullish(),
      }),
    )
    .mutation(({ ctx, input }) => createLabel(input, ctx.actor)),
  update: procedure
    .input(
      z.object({
        id: z.uuid(),
        name: z.string().optional(),
        color: z.string().optional(),
        description: z.string().nullish(),
        parentId: z.uuid().nullable().optional(),
      }),
    )
    .mutation(({ ctx, input }) => updateLabel(input, ctx.actor)),
  delete: procedure
    .input(z.object({ id: z.uuid() }))
    .mutation(({ ctx, input }) => deleteLabel(input.id, ctx.actor)),
});
