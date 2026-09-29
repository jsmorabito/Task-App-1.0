import { asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '../../db';
import { labelTeamIds } from '../../services/labels';
import { createTeam, listTeams, updateTeam } from '../../services/teams';
import { procedure, router } from '../trpc';

const { workflowStates, labels } = schema;

export const teamRouter = router({
  list: procedure.query(() => listTeams()),
  create: procedure
    .input(
      z.object({
        key: z.string(),
        name: z.string().trim().min(1),
        icon: z.string().nullish(),
        parentId: z.uuid().nullish(),
      }),
    )
    .mutation(({ input }) => createTeam(input)),
  update: procedure
    .input(
      z.object({
        id: z.uuid(),
        icon: z.string().nullish(),
        parentId: z.uuid().nullable().optional(),
      }),
    )
    .mutation(({ input }) => updateTeam(input)),
});

export const stateRouter = router({
  list: procedure
    .input(z.object({ teamId: z.uuid() }))
    .query(({ input }) =>
      db
        .select()
        .from(workflowStates)
        .where(eq(workflowStates.teamId, input.teamId))
        .orderBy(asc(workflowStates.position)),
    ),
});

export const labelRouter = router({
  // The labels the team's issues can use: its own and its ancestors'.
  list: procedure.input(z.object({ teamId: z.uuid() })).query(async ({ input }) =>
    db
      .select()
      .from(labels)
      .where(inArray(labels.teamId, await labelTeamIds(db, input.teamId)))
      .orderBy(asc(labels.name)),
  ),
});
