import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '../../db';
import { createTeam, listTeams } from '../../services/teams';
import { publicProcedure, router } from '../trpc';

const { workflowStates, labels, projects } = schema;

export const teamRouter = router({
  list: publicProcedure.query(() => listTeams()),
  create: publicProcedure
    .input(z.object({ key: z.string(), name: z.string().trim().min(1) }))
    .mutation(({ input }) => createTeam(input)),
});

export const stateRouter = router({
  list: publicProcedure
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
  list: publicProcedure
    .input(z.object({ teamId: z.uuid() }))
    .query(({ input }) =>
      db.select().from(labels).where(eq(labels.teamId, input.teamId)).orderBy(asc(labels.name)),
    ),
});

export const projectRouter = router({
  list: publicProcedure.query(() => db.select().from(projects).orderBy(asc(projects.name))),
  create: publicProcedure
    .input(z.object({ name: z.string().trim().min(1), description: z.string().optional() }))
    .mutation(async ({ input }) => {
      const [project] = await db.insert(projects).values(input).returning();
      return project!;
    }),
});
