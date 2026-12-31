import { z } from 'zod';
import { parseQuickAdd } from '../llm';
import { calendarFeed } from '../services/calendar';
import { agentRouter } from './routers/agent';
import { assigneeRouter } from './routers/assignee';
import { apiAccessRouter } from './routers/api-access';
import { checklistRouter } from './routers/checklist';
import { connectorRouter } from './routers/connector';
import { favoriteRouter } from './routers/favorite';
import { inboxRouter } from './routers/inbox';
import { initiativeRouter } from './routers/initiative';
import { issueRouter } from './routers/issue';
import { milestoneRouter } from './routers/milestone';
import { oauthRouter } from './routers/oauth';
import { projectRouter } from './routers/project';
import { projectActivityRouter } from './routers/project-activity';
import { recurringIssueRouter } from './routers/recurring-issue';
import { reminderRouter } from './routers/reminder';
import { triageRouter } from './routers/triage';
import { triageRuleRouter } from './routers/triage-rules';
import { labelRouter, stateRouter, teamRouter } from './routers/team';
import { serverRouter } from './routers/server';
import { sidebarRouter } from './routers/sidebar';
import { supportRouter } from './routers/support';
import { userRouter } from './routers/user';
import { workspaceRouter } from './routers/workspace';
import { procedure, router, sessionProcedure } from './trpc';

export const appRouter = router({
  team: teamRouter,
  state: stateRouter,
  assignee: assigneeRouter,
  label: labelRouter,
  initiative: initiativeRouter,
  project: projectRouter,
  projectActivity: projectActivityRouter,
  milestone: milestoneRouter,
  issue: issueRouter,
  recurringIssue: recurringIssueRouter,
  reminder: reminderRouter,
  triage: triageRouter,
  triageRule: triageRuleRouter,
  inbox: inboxRouter,
  favorite: favoriteRouter,
  checklist: checklistRouter,
  sidebar: sidebarRouter,
  connector: connectorRouter,
  oauth: oauthRouter,
  apiAccess: apiAccessRouter,
  agent: agentRouter,
  user: userRouter,
  workspace: workspaceRouter,
  server: serverRouter,
  support: supportRouter,
  /** Settings shows the subscribe URL, the person's own. */
  calendar: router({ feed: sessionProcedure.query(({ ctx }) => calendarFeed(ctx.actor)) }),
  ai: router({
    parseQuickAdd: procedure
      .input(z.object({ text: z.string().trim().min(1) }))
      .mutation(({ input }) => parseQuickAdd(input.text)),
  }),
});

// The web app imports only this type, so the API stays end-to-end typed with no codegen.
export type AppRouter = typeof appRouter;
