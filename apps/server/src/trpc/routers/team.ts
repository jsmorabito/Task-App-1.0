import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '../../db';
import { listLabelsFor } from '../../services/labels';
import { createTeam, listTeams, updateTeam } from '../../services/teams';
import { procedure, router } from '../trpc';

const { workflowStates } = schema;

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
        name: z.string().trim().min(1).max(100).optional(),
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
  // The labels offered to the team's issues: its own and its ancestors', then other teams'.
  list: procedure
    .input(z.object({ teamId: z.uuid() }))
    .query(({ input }) => listLabelsFor(db, input.teamId)),
});
