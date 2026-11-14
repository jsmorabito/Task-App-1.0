// The MCP tools, shared by the stdio server (mcp.ts, local) and the HTTP endpoint
// (routes/mcp.ts, when the app is hosted). Same tools either way.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { db } from './db';
import {
  addProjectToInitiative,
  createInitiative,
  getInitiative,
  listInitiatives,
  removeProjectFromInitiative,
  updateInitiative,
} from './services/initiatives';
import { createAgent, listAssignees } from './services/assignees';
import { addComment, createIssue, getIssue, listIssues, updateIssue } from './services/issues';
import { addIssueResource, removeIssueResource } from './services/issue-resources';
import { addRelation, listRelations, removeRelation } from './services/relations';
import { clearReminder, setReminder } from './services/reminders';
import {
  createMilestone,
  listMilestones,
  reorderMilestones,
  updateMilestone,
} from './services/milestones';
import {
  addProjectComment,
  listProjectActivity,
  postProjectUpdate,
} from './services/project-activity';
import {
  createProject,
  getProject,
  listNextActions,
  listProjects,
  updateProject,
} from './services/projects';
import {
  addIssueResourceInput,
  addProjectCommentInput,
  addRelationInput,
  createInitiativeInput,
  createIssueInput,
  createMilestoneInput,
  createProjectInput,
  initiativeProjectInput,
  initiativeRef,
  issueRef,
  listInitiativesInput,
  listIssuesInput,
  listProjectsInput,
  milestoneRef,
  postProjectUpdateInput,
  projectRef,
  removeRelationInput,
  reorderMilestonesInput,
  setReminderInput,
  updateInitiativeInput,
  updateIssueInput,
  updateMilestoneInput,
  updateProjectInput,
} from './services/schemas';
import { createTeam, listTeams, resolveTeam, updateTeam } from './services/teams';
import {
  STATE_TYPES,
  createState,
  deleteState,
  listStates,
  reorderStates,
  updateState,
} from './services/workflow-states';

const json = (data: unknown) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
});

// Keep list output compact; get_issue returns the full record.
const summarize = (i: Awaited<ReturnType<typeof listIssues>>[number]) => ({
  identifier: i.identifier,
  title: i.title,
  status: i.state.name,
  priority: i.priority,
  assignee: i.assignee?.name ?? null,
  dueDate: i.dueDate,
  dueTime: i.dueTime,
  targetDate: i.targetDate,
  labels: i.labels.map((l) => l.name),
  project: i.project?.name ?? null,
  milestone: i.milestone?.name ?? null,
});

export function createMcpServer() {
  const server = new McpServer({ name: 'task-app', version: '0.1.0' });

  server.registerTool(
    'list_teams',
    {
      description:
        'List teams and their keys (the prefix of issue identifiers, e.g. TSK), in hierarchy order. A sub-team has a `parentId`; `depth` is 0 for a top-level team.',
    },
    async () => json(await listTeams()),
  );

  server.registerTool(
    'set_team_parent',
    {
      description:
        "Nest a team under another as its sub-team, or un-nest it (parent null). Its own sub-teams move with it. At most 5 levels deep. Labels its issues used from former ancestors become the team's own copies.",
      inputSchema: {
        teamKey: z.string().trim().min(1).describe('The team to move, e.g. WEB'),
        parentKey: z
          .string()
          .trim()
          .min(1)
          .nullable()
          .describe('The new parent team key, or null for top level'),
      },
    },
    async ({ teamKey, parentKey }) => {
      const team = await resolveTeam(db, { teamKey });
      const parent = parentKey ? await resolveTeam(db, { teamKey: parentKey }) : null;
      return json(await updateTeam({ id: team.id, parentId: parent?.id ?? null }));
    },
  );

  server.registerTool(
    'create_team',
    {
      description:
        'Create a team with the default statuses (Backlog, Todo, In Progress, Done, Canceled). Use edit statuses tools afterwards to customize them.',
      inputSchema: {
        name: z.string().trim().min(1).describe('Team name, e.g. "Content inbox"'),
        key: z.string().trim().min(1).describe('Identifier prefix, e.g. INB (unique)'),
        icon: z.string().trim().nullable().optional().describe('A lucide icon name, e.g. "inbox"'),
        parentKey: z.string().trim().min(1).optional().describe('Key of the parent team, if any'),
      },
    },
    async ({ name, key, icon, parentKey }) => {
      const parent = parentKey ? await resolveTeam(db, { teamKey: parentKey }) : null;
      return json(await createTeam({ name, key, icon, parentId: parent?.id ?? null }));
    },
  );

  server.registerTool(
    'list_statuses',
    {
      description: "List a team's workflow statuses in order, with their ids and types.",
      inputSchema: { teamKey: z.string().trim().min(1) },
    },
    async ({ teamKey }) => {
      const team = await resolveTeam(db, { teamKey });
      return json(await listStates(team.id));
    },
  );

  const statusIn = async (teamKey: string, name: string) => {
    const team = await resolveTeam(db, { teamKey });
    const state = (await listStates(team.id)).find(
      (s) => s.name.toLowerCase() === name.trim().toLowerCase(),
    );
    if (!state) throw new Error(`No status named "${name}" in team ${teamKey}`);
    return { team, state };
  };

  server.registerTool(
    'add_status',
    {
      description:
        "Add a status to a team, at the end of its type's group. Type is one of backlog, unstarted, started, completed, canceled.",
      inputSchema: {
        teamKey: z.string().trim().min(1),
        name: z.string().trim().min(1),
        type: z.enum(STATE_TYPES),
      },
    },
    async ({ teamKey, name, type }) => {
      const team = await resolveTeam(db, { teamKey });
      return json(await createState({ teamId: team.id, name, type }));
    },
  );

  server.registerTool(
    'rename_status',
    {
      description: 'Rename a status of a team (matched by its current name).',
      inputSchema: {
        teamKey: z.string().trim().min(1),
        name: z.string().trim().min(1).describe('Current name'),
        newName: z.string().trim().min(1),
      },
    },
    async ({ teamKey, name, newName }) => {
      const { state } = await statusIn(teamKey, name);
      return json(await updateState({ id: state.id, name: newName }));
    },
  );

  server.registerTool(
    'reorder_statuses',
    {
      description:
        "Reorder a team's statuses. `names` lists every status once; a status stays within its type's group (types keep workflow order).",
      inputSchema: {
        teamKey: z.string().trim().min(1),
        names: z.array(z.string().trim().min(1)).min(1),
      },
    },
    async ({ teamKey, names }) => {
      const team = await resolveTeam(db, { teamKey });
      const states = await listStates(team.id);
      const ids = names.map((n) => {
        const s = states.find((x) => x.name.toLowerCase() === n.toLowerCase());
        if (!s) throw new Error(`No status named "${n}" in team ${teamKey}`);
        return s.id;
      });
      await reorderStates({ teamId: team.id, ids });
      return json(await listStates(team.id));
    },
  );

  server.registerTool(
    'remove_status',
    {
      description:
        'Remove a status from a team. Its issues move to `replacement`, another status of the team. A team keeps at least one status of each type.',
      inputSchema: {
        teamKey: z.string().trim().min(1),
        name: z.string().trim().min(1),
        replacement: z.string().trim().min(1).describe('Name of the status its issues move to'),
      },
    },
    async ({ teamKey, name, replacement }) => {
      const { state } = await statusIn(teamKey, name);
      const { state: repl } = await statusIn(teamKey, replacement);
      await deleteState({ id: state.id, replacementId: repl.id }, 'mcp');
      return json({ removed: state.name, movedTo: repl.name });
    },
  );

  server.registerTool(
    'list_issues',
    {
      description:
        "List issues, newest first. Filter by team key, status name, status type, project, milestone, or title text. A team filter includes its sub-teams' issues unless includeSubTeams is false.",
      inputSchema: listIssuesInput.shape,
    },
    async (args) => json((await listIssues(args)).map(summarize)),
  );

  server.registerTool(
    'get_issue',
    {
      description:
        'Get one issue with description, comments, sub-issues, links (`resources`), and where it came from (`links`).',
      inputSchema: { ref: issueRef.describe('Identifier like TSK-12, or the issue uuid') },
    },
    async ({ ref }) => json(await getIssue(ref)),
  );

  server.registerTool(
    'create_issue',
    {
      description:
        'Create an issue. Priority: 0 none, 1 urgent, 2 high, 3 medium, 4 low. Assignee: "me" or an agent name. Status by name (default Todo). Description is Markdown. dueDate is the exact day it is scheduled (YYYY-MM-DD); targetDate is roughly when — a month, quarter, half-year or year (YYYY-MM, YYYY-Qn, YYYY-Hn, YYYY), independent of dueDate. An unstarted issue whose target period has not begun is left out of next actions.',
      inputSchema: createIssueInput.shape,
    },
    async (args) => json(await createIssue(args, 'mcp')),
  );

  server.registerTool(
    'update_issue',
    {
      description:
        'Update an issue. Omitted fields are unchanged; null clears description/project/milestone/dueDate/dueTime/targetDate/estimate. targetDate is YYYY-MM, YYYY-Qn, YYYY-Hn or YYYY (never a day: that is dueDate). `labels` replaces all labels. Move it by setting `state` (e.g. "Done"). Setting `milestoneId` also moves the issue into that milestone\'s project; changing the project clears the milestone. Clearing dueDate also clears dueTime; setting dueTime requires a dueDate (existing or in the same call). `teamKey`/`teamId` moves the issue to another team: it gets a new identifier there (the old one still resolves), the status of the same name or type, and that team\'s labels.',
      inputSchema: { ref: issueRef, ...updateIssueInput.shape },
    },
    async ({ ref, ...patch }) => json(await updateIssue(ref, patch, 'mcp')),
  );

  server.registerTool(
    'add_comment',
    {
      description: 'Add a Markdown comment to an issue.',
      inputSchema: { ref: issueRef, body: z.string().min(1) },
    },
    async ({ ref, body }) => json(await addComment(ref, body, 'mcp')),
  );

  server.registerTool(
    'add_link',
    {
      description:
        'Attach a URL to an issue (its Resources, like Linear\'s "Add link"). The title defaults to the page\'s own. Adding a URL the issue already has returns that link. get_issue lists them as `resources`.',
      inputSchema: addIssueResourceInput.shape,
    },
    async (input) => json(await addIssueResource(input, 'mcp')),
  );

  server.registerTool(
    'remove_link',
    {
      description:
        "Remove a link from an issue's resources, by its id (from get_issue's `resources`).",
      inputSchema: { id: z.uuid() },
    },
    async ({ id }) => {
      await removeIssueResource(id, 'mcp');
      return json({ ok: true });
    },
  );

  server.registerTool(
    'add_relation',
    {
      description:
        "Relate two issues, like Linear's \"Mark as\". `kind` reads from `ref`'s side: blockedBy = `ref` can't proceed until `otherRef` is done; blocking = `ref` holds up `otherRef`; related; duplicateOf = `ref` duplicates `otherRef` (an open `ref` is then canceled). Two issues have at most one relation: a new kind replaces the old. Returns `ref`'s relations (also in get_issue as `relations`).",
      inputSchema: addRelationInput.shape,
    },
    async (input) => json(await listRelations(db, await addRelation(input, 'mcp'))),
  );

  server.registerTool(
    'remove_relation',
    {
      description:
        "Remove the relation between two issues (whatever its kind). Returns `ref`'s remaining relations.",
      inputSchema: removeRelationInput.shape,
    },
    async (input) => json(await listRelations(db, await removeRelation(input, 'mcp'))),
  );

  server.registerTool(
    'list_assignees',
    {
      description:
        'List who issues can be assigned to: the owner ("Me") and the agents, each with how many issues they hold. To assign, pass `assignee` ("me" or an agent name) to create_issue / update_issue; null unassigns. list_issues takes `assignee` too ("none" = unassigned).',
    },
    async () => json(await listAssignees()),
  );

  server.registerTool(
    'create_agent',
    {
      description:
        'Add an agent that issues can be assigned to (e.g. "Claude", "Local Llama"). Assigning to an unknown name in create_issue / update_issue does this too. Returns the existing one if the name is taken.',
      inputSchema: { name: z.string().trim().min(1).max(60) },
    },
    async ({ name }) => json(await createAgent(name)),
  );

  server.registerTool(
    'set_reminder',
    {
      description:
        'Remind the owner about an issue: at `remindAt` it shows up in their inbox ("You asked to be reminded about this issue"). Replaces the issue\'s pending reminder. `remindAt` is an ISO 8601 date-time with an offset, in the future. get_issue shows the pending one as `reminder`.',
      inputSchema: setReminderInput.shape,
    },
    async ({ ref, remindAt }) => json(await setReminder(ref, new Date(remindAt), 'mcp')),
  );

  server.registerTool(
    'clear_reminder',
    {
      description: "Cancel an issue's pending reminder.",
      inputSchema: { ref: issueRef },
    },
    async ({ ref }) => {
      await clearReminder(ref);
      return json({ ok: true });
    },
  );

  server.registerTool(
    'list_projects',
    {
      description:
        'List projects. Filter by status (planned, started, paused, completed, canceled).',
      inputSchema: listProjectsInput.shape,
    },
    async (args) => json(await listProjects(args)),
  );

  server.registerTool(
    'get_project',
    {
      description: 'Get one project by id.',
      inputSchema: { id: projectRef },
    },
    async ({ id }) => json(await getProject(id)),
  );

  server.registerTool(
    'create_project',
    {
      description:
        'Create a project. Status defaults to "planned". Goal is a one-line desired outcome (max 200 chars); description is Markdown. Dates are fuzzy: YYYY-MM-DD, YYYY-MM, YYYY-Qn, YYYY-Hn or YYYY (results carry startResolution/targetResolution); the start must not be after the target.',
      inputSchema: createProjectInput.shape,
    },
    async (args) => json(await createProject(args)),
  );

  server.registerTool(
    'update_project',
    {
      description:
        'Update a project. Omitted fields are unchanged; null (or an empty goal) clears description/goal/startDate/targetDate. Dates are fuzzy: YYYY-MM-DD, YYYY-MM, YYYY-Qn, YYYY-Hn or YYYY (results carry startResolution/targetResolution); the start must not be after the target.',
      inputSchema: { id: projectRef, ...updateProjectInput.shape },
    },
    async ({ id, ...patch }) => json(await updateProject(id, patch)),
  );

  server.registerTool(
    'list_next_actions',
    {
      description:
        'List every started project with its goal and its next action: the first open issue (not backlog) — in-progress issues first, then by milestone order, priority, due date. nextAction is null when nothing is eligible (backlog counts backlog issues; parked counts unstarted issues whose targetDate period has not begun, which are not eligible until it does). Complete one with update_issue({ ref: nextAction.identifier, stateId: nextAction.doneStateId }); the next issue is promoted automatically.',
      inputSchema: {},
    },
    async () => json(await listNextActions()),
  );

  server.registerTool(
    'list_project_activity',
    {
      description:
        "List a project's activity feed, newest first: comments and project updates (health, body, progress). Each entry has kind ('comment' | 'update'), id, at, and row.",
      inputSchema: { projectId: projectRef },
    },
    async ({ projectId }) => json(await listProjectActivity(projectId)),
  );

  server.registerTool(
    'add_project_comment',
    {
      description: "Add a comment to a project's activity feed.",
      inputSchema: addProjectCommentInput.shape,
    },
    async (args) => json(await addProjectComment(args, 'mcp')),
  );

  server.registerTool(
    'post_project_update',
    {
      description:
        "Post a project update: health (on_track, at_risk, off_track) and a body (may be empty). The project's progress (% of non-canceled issues completed) is recorded automatically.",
      inputSchema: postProjectUpdateInput.shape,
    },
    async (args) => json(await postProjectUpdate(args, 'mcp')),
  );

  server.registerTool(
    'list_milestones',
    {
      description:
        "List a project's milestones in their manual order, each with progress (completed / total non-canceled issues).",
      inputSchema: { projectId: projectRef },
    },
    async ({ projectId }) => json(await listMilestones(projectId)),
  );

  server.registerTool(
    'create_milestone',
    {
      description:
        "Create a milestone at the end of a project's milestone list. Target date is YYYY-MM-DD. Assign issues to it with update_issue({ milestoneId }).",
      inputSchema: createMilestoneInput.shape,
    },
    async (args) => json(await createMilestone(args)),
  );

  server.registerTool(
    'update_milestone',
    {
      description:
        'Update a milestone. Omitted fields are unchanged; null clears description/targetDate.',
      inputSchema: { id: milestoneRef, ...updateMilestoneInput.shape },
    },
    async ({ id, ...patch }) => json(await updateMilestone(id, patch)),
  );

  server.registerTool(
    'reorder_milestones',
    {
      description:
        "Set the order of a project's milestones. `ids` must list every milestone of the project exactly once, in the new order (get them from list_milestones).",
      inputSchema: reorderMilestonesInput.shape,
    },
    async (args) => {
      await reorderMilestones(args);
      return json(await listMilestones(args.projectId));
    },
  );

  // Initiatives: goals above projects. No delete tool (deleting is web-only).
  server.registerTool(
    'list_initiatives',
    {
      description:
        "List initiatives (goals that group projects), with each one's progress and project count. Filter by status (proposed, planned, active, completed, canceled), by team (includes sub-teams), or by projectId (the initiatives a project belongs to).",
      inputSchema: listInitiativesInput.shape,
    },
    async (args) => json(await listInitiatives(args)),
  );

  server.registerTool(
    'get_initiative',
    {
      description:
        'Get one initiative by id, with its labels, its projects (each with progress) and its overall progress.',
      inputSchema: { id: initiativeRef },
    },
    async ({ id }) => json(await getInitiative(id)),
  );

  server.registerTool(
    'create_initiative',
    {
      description:
        'Create an initiative. Status defaults to "planned", priority to 0 (1 urgent … 4 low). Description is Markdown. Dates are fuzzy: YYYY-MM-DD, YYYY-MM, YYYY-Qn, YYYY-Hn or YYYY (results carry startResolution/targetResolution); the start must not be after the target. Team by teamId or teamKey (optional). Labels are initiative labels by name (created if new, separate from issue labels). projectIds links existing projects.',
      inputSchema: createInitiativeInput.shape,
    },
    async (args) => json(await createInitiative(args)),
  );

  server.registerTool(
    'update_initiative',
    {
      description:
        'Update an initiative. Omitted fields are unchanged; null clears description/startDate/targetDate/teamId; labels replaces the whole set. Use add/remove_project_to/from_initiative for projects. Dates are fuzzy: YYYY-MM-DD, YYYY-MM, YYYY-Qn, YYYY-Hn or YYYY (results carry startResolution/targetResolution); the start must not be after the target.',
      inputSchema: { id: initiativeRef, ...updateInitiativeInput.shape },
    },
    async ({ id, ...patch }) => json(await updateInitiative(id, patch)),
  );

  server.registerTool(
    'add_project_to_initiative',
    {
      description:
        'Add a project to an initiative (a project can be in several). Adding one that is already there changes nothing.',
      inputSchema: initiativeProjectInput.shape,
    },
    async (args) => json(await addProjectToInitiative(args)),
  );

  server.registerTool(
    'remove_project_from_initiative',
    {
      description: 'Remove a project from an initiative. The project and its issues are unchanged.',
      inputSchema: initiativeProjectInput.shape,
    },
    async (args) => json(await removeProjectFromInitiative(args)),
  );

  return server;
}
