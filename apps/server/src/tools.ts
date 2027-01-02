// The tool table: every operation Claude can perform on Task App, defined once and served by two
// front doors — the MCP server (mcp-tools.ts: stdio locally, /mcp hosted) and the in-app agent
// (services/agent.ts). Handlers are thin calls into services/; `ctx` is who is acting
// ('mcp' or 'agent-chat'), recorded in history like any other write.
import { z } from 'zod';
import type { PersonActor } from './services/actor';
import type { Scope } from './services/scope';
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
import {
  addChecklistItem,
  checklistText,
  listChecklist,
  removeChecklistItems,
  setChecklistItemDone,
  updateChecklistItem,
} from './services/checklist';
import { addComment, createIssue, getIssue, listIssues, updateIssue } from './services/issues';
import { addImage, imageIds, imageInfo } from './services/images';
import { addIssueResource, removeIssueResource } from './services/issue-resources';
import { addRelation, listRelations, removeRelation } from './services/relations';
import { clearReminder, setReminder } from './services/reminders';
import {
  acceptIssue,
  declineIssue,
  disableTriage,
  disableWorkspaceTriage,
  enableTriage,
  enableWorkspaceTriage,
  getWorkspaceTriage,
  listTriage,
  routeIssue,
  snoozeIssue,
  triageCounts,
  unsnoozeIssue,
} from './services/triage';
import { createRule, listRules, reorderRules, updateRule } from './services/triage-rules';
import { getSuggestions } from './services/triage-suggestions';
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
  acceptIssueInput,
  createTriageRuleInput,
  listTriageRulesInput,
  reorderTriageRulesInput,
  updateTriageRuleInput,
  declineIssueInput,
  listTriageInput,
  routeIssueInput,
  snoozeIssueInput,
  addImageInput,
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

/** Who a tool acts as (services/actor.ts): through what, and for whom ("me"). */
export type ToolContext = PersonActor;

export type ToolDef = {
  name: string;
  description: string;
  /** Zod shape of the input; absent = the tool takes no arguments (MCP lists no inputSchema). */
  input?: z.ZodRawShape;
  /**
   * The ids of the stored images in a result, which an MCP client is shown after the text, as far as
   * they fit (mcp-tools.ts). The in-app agent gets the text alone: its model may not take images.
   */
  images?: (result: unknown) => string[];
  /** Changes data (so the web refetches after it, and it counts as a write). */
  write: boolean;
  run: (args: Record<string, unknown>, ctx: ToolContext) => Promise<unknown>;
};

// Typed at the definition (args inferred from the shape), erased in the table.
function tool<S extends z.ZodRawShape = Record<never, never>, R = unknown>(t: {
  name: string;
  description: string;
  input?: S;
  write: boolean;
  images?: (result: R) => string[];
  run: (args: z.infer<z.ZodObject<S>>, ctx: ToolContext) => Promise<R>;
}): ToolDef {
  return t as unknown as ToolDef;
}

const statusIn = async (teamKey: string, name: string, scope: Scope) => {
  const team = await resolveTeam(db, { teamKey }, scope);
  const state = (await listStates(team.id, scope)).find(
    (s) => s.name.toLowerCase() === name.trim().toLowerCase(),
  );
  if (!state) throw new Error(`No status named "${name}" in team ${teamKey}`);
  return { team, state };
};

export const TOOLS: ToolDef[] = [
  tool({
    name: 'list_teams',
    write: false,
    description:
      'List teams and their keys (the prefix of issue identifiers, e.g. TSK), in hierarchy order. A sub-team has a `parentId`; `depth` is 0 for a top-level team.',
    run: async (_args, ctx) => await listTeams(ctx),
  }),

  tool({
    name: 'set_team_parent',
    write: true,
    description:
      "Nest a team under another as its sub-team, or un-nest it (parent null). Its own sub-teams move with it. At most 5 levels deep. Labels its issues used from former ancestors become the team's own copies.",
    input: {
      teamKey: z.string().trim().min(1).describe('The team to move, e.g. WEB'),
      parentKey: z
        .string()
        .trim()
        .min(1)
        .nullable()
        .describe('The new parent team key, or null for top level'),
    },
    run: async ({ teamKey, parentKey }, ctx) => {
      const team = await resolveTeam(db, { teamKey }, ctx);
      const parent = parentKey ? await resolveTeam(db, { teamKey: parentKey }, ctx) : null;
      return await updateTeam({ id: team.id, parentId: parent?.id ?? null }, ctx);
    },
  }),

  tool({
    name: 'create_team',
    write: true,
    description:
      'Create a team with the default statuses (Backlog, Todo, In Progress, Done, Canceled). Use edit statuses tools afterwards to customize them.',
    input: {
      name: z.string().trim().min(1).describe('Team name, e.g. "Content inbox"'),
      key: z.string().trim().min(1).describe('Identifier prefix, e.g. INB (unique)'),
      icon: z.string().trim().nullable().optional().describe('A lucide icon name, e.g. "inbox"'),
      parentKey: z.string().trim().min(1).optional().describe('Key of the parent team, if any'),
    },
    run: async ({ name, key, icon, parentKey }, ctx) => {
      const parent = parentKey ? await resolveTeam(db, { teamKey: parentKey }, ctx) : null;
      return await createTeam({ name, key, icon, parentId: parent?.id ?? null }, ctx);
    },
  }),

  tool({
    name: 'update_team',
    write: true,
    description:
      "Change a team's name, key or icon. Omitted fields are unchanged; a null icon goes back to the key's first letter. A new key renames every issue of the team (TSK-12 → ENG-12), and the old identifiers still resolve: change it only when asked to. set_team_parent moves a team.",
    input: {
      teamKey: z.string().trim().min(1).describe("The team's current key, e.g. WEB"),
      name: z.string().trim().min(1).max(100).optional().describe('New team name'),
      key: z.string().trim().min(1).optional().describe('New identifier prefix, e.g. ENG (unique)'),
      icon: z.string().trim().nullable().optional().describe('A lucide icon name, e.g. "inbox"'),
    },
    run: async ({ teamKey, name, key, icon }, ctx) => {
      const team = await resolveTeam(db, { teamKey }, ctx);
      return await updateTeam({ id: team.id, name, key, icon }, ctx);
    },
  }),

  tool({
    name: 'list_statuses',
    write: false,
    description: "List a team's workflow statuses in order, with their ids and types.",
    input: { teamKey: z.string().trim().min(1) },
    run: async ({ teamKey }, ctx) => {
      const team = await resolveTeam(db, { teamKey }, ctx);
      return await listStates(team.id, ctx);
    },
  }),

  tool({
    name: 'add_status',
    write: true,
    description:
      "Add a status to a team, at the end of its type's group. Type is one of backlog, unstarted, started, completed, canceled. To turn a team's triage on, use set_team_triage.",
    input: {
      teamKey: z.string().trim().min(1),
      name: z.string().trim().min(1),
      type: z.enum(STATE_TYPES),
    },
    run: async ({ teamKey, name, type }, ctx) => {
      const team = await resolveTeam(db, { teamKey }, ctx);
      return await createState({ teamId: team.id, name, type }, ctx);
    },
  }),

  tool({
    name: 'rename_status',
    write: true,
    description: 'Rename a status of a team (matched by its current name).',
    input: {
      teamKey: z.string().trim().min(1),
      name: z.string().trim().min(1).describe('Current name'),
      newName: z.string().trim().min(1),
    },
    run: async ({ teamKey, name, newName }, ctx) => {
      const { state } = await statusIn(teamKey, name, ctx);
      return await updateState({ id: state.id, name: newName }, ctx);
    },
  }),

  tool({
    name: 'reorder_statuses',
    write: true,
    description:
      "Reorder a team's statuses. `names` lists every status once; a status stays within its type's group (types keep workflow order).",
    input: {
      teamKey: z.string().trim().min(1),
      names: z.array(z.string().trim().min(1)).min(1),
    },
    run: async ({ teamKey, names }, ctx) => {
      const team = await resolveTeam(db, { teamKey }, ctx);
      const states = await listStates(team.id, ctx);
      const ids = names.map((n) => {
        const s = states.find((x) => x.name.toLowerCase() === n.toLowerCase());
        if (!s) throw new Error(`No status named "${n}" in team ${teamKey}`);
        return s.id;
      });
      await reorderStates({ teamId: team.id, ids }, ctx);
      return await listStates(team.id, ctx);
    },
  }),

  tool({
    name: 'remove_status',
    write: true,
    description:
      'Remove a status from a team. Its issues move to `replacement`, another status of the team. A team keeps at least one status of each type.',
    input: {
      teamKey: z.string().trim().min(1),
      name: z.string().trim().min(1),
      replacement: z.string().trim().min(1).describe('Name of the status its issues move to'),
    },
    run: async ({ teamKey, name, replacement }, ctx) => {
      const { state } = await statusIn(teamKey, name, ctx);
      const { state: repl } = await statusIn(teamKey, replacement, ctx);
      await deleteState({ id: state.id, replacementId: repl.id }, ctx);
      return { removed: state.name, movedTo: repl.name };
    },
  }),

  tool({
    name: 'list_issues',
    write: false,
    description:
      "List issues, newest first. Filter by team key, status name, status type, project, milestone, or title text. A team filter includes its sub-teams' issues unless includeSubTeams is false. Issues waiting in triage are left out unless stateType is 'triage' or includeTriage is true (list_triage shows the queues).",
    input: listIssuesInput.shape,
    run: async (args, ctx) => (await listIssues(args, ctx)).map(summarize),
  }),

  tool({
    name: 'get_issue',
    write: false,
    description:
      'Get one issue with description, comments, sub-issues, links (`resources`), and where it came from (`links`). `![…](/files/<id>)` in a text is an image: over MCP the first few follow the text, and get_image shows one that was left out.',
    input: { ref: issueRef.describe('Identifier like TSK-12, or the issue uuid') },
    run: async ({ ref }, ctx) => await getIssue(ref, ctx),
    // After `run`: its type comes from there.
    images: (issue) =>
      imageIds([issue.description ?? '', ...issue.comments.map((c) => c.body)].join('\n')),
  }),

  tool({
    name: 'create_issue',
    write: true,
    description:
      'Create an issue. Priority: 0 none, 1 urgent, 2 high, 3 medium, 4 low. Assignee: "me" (the person you act for), a person\'s name or an agent name. Status by name; without one, an issue from MCP lands in the team\'s triage when it has triage on (for the owner to accept), else in its Backlog — from the in-app agent only with `triage: true`, since it acts for the owner. Without a team it goes to the workspace triage (unrouted) when that is on, else to the first team. Description is Markdown. dueDate is the exact day it is scheduled (YYYY-MM-DD); targetDate is roughly when — a month, quarter, half-year or year (YYYY-MM, YYYY-Qn, YYYY-Hn, YYYY), independent of dueDate. An unstarted issue whose target period has not begun is left out of next actions.',
    input: createIssueInput.shape,
    run: async (args, ctx) => await createIssue(args, ctx),
  }),

  tool({
    name: 'update_issue',
    write: true,
    description:
      'Update an issue. Omitted fields are unchanged; null clears description/project/milestone/dueDate/dueTime/targetDate/estimate. targetDate is YYYY-MM, YYYY-Qn, YYYY-Hn or YYYY (never a day: that is dueDate). `labels` replaces all labels. Move it by setting `state` (e.g. "Done"). Setting `milestoneId` also moves the issue into that milestone\'s project; changing the project clears the milestone. Clearing dueDate also clears dueTime; setting dueTime requires a dueDate (existing or in the same call). `teamKey`/`teamId` moves the issue to another team: it gets a new identifier there (the old one still resolves), the status of the same name or type, and that team\'s labels.',
    input: { ref: issueRef, ...updateIssueInput.shape },
    run: async ({ ref, ...patch }, ctx) => await updateIssue(ref, patch, ctx),
  }),

  tool({
    name: 'add_comment',
    write: true,
    description:
      'Add a Markdown comment to an issue. `[@Name](/person/<assignee id>)` (ids: list_assignees) mentions a person: it reaches their inbox.',
    input: { ref: issueRef, body: z.string().min(1) },
    run: async ({ ref, body }, ctx) => await addComment(ref, body, ctx),
  }),

  tool({
    name: 'get_image',
    write: false,
    description:
      'Look at an image from any description, comment or update, where it is written `![…](/files/<id>)`. The in-app agent gets only its type and size.',
    input: { id: z.string().describe('The id, or the whole /files/<id>') },
    run: async ({ id }, ctx) => await imageInfo(id, ctx),
    images: (image) => [image.id],
  }),

  tool({
    name: 'add_image',
    write: true,
    description:
      "Add a PNG, JPEG, WebP or GIF image (up to 10 MB) from a public `url` or from base64 `data`. Returns the `markdown` that shows it: put that on a line of its own in a description or comment (create_issue, update_issue, add_comment, …), or give `ref` to add it at the end of that issue's description. An image no text uses is deleted after a day. Prefer `url`; a file behind a sign-in can only come as `data`.",
    input: addImageInput.shape,
    run: async (input, ctx) => await addImage(input, ctx),
  }),

  tool({
    name: 'add_link',
    write: true,
    description:
      "Attach a URL to an issue (its Resources). The title defaults to the page's own. Adding a URL the issue already has returns that link. get_issue lists them as `resources`.",
    input: addIssueResourceInput.shape,
    run: async (input, ctx) => await addIssueResource(input, ctx),
  }),

  tool({
    name: 'remove_link',
    write: true,
    description:
      "Remove a link from an issue's resources, by its id (from get_issue's `resources`).",
    input: { id: z.uuid() },
    run: async ({ id }, ctx) => {
      await removeIssueResource(id, ctx);
      return { ok: true };
    },
  }),

  tool({
    name: 'add_relation',
    write: true,
    description:
      "Relate two issues. `kind` reads from `ref`'s side: blockedBy = `ref` can't proceed until `otherRef` is done; blocking = `ref` holds up `otherRef`; related; duplicateOf = `ref` duplicates `otherRef` (an open `ref` is then canceled). Two issues have at most one relation: a new kind replaces the old. Returns `ref`'s relations (also in get_issue as `relations`).",
    input: addRelationInput.shape,
    run: async (input, ctx) => await listRelations(db, await addRelation(input, ctx)),
  }),

  tool({
    name: 'remove_relation',
    write: true,
    description:
      "Remove the relation between two issues (whatever its kind). Returns `ref`'s remaining relations.",
    input: removeRelationInput.shape,
    run: async (input, ctx) => await listRelations(db, await removeRelation(input, ctx)),
  }),

  tool({
    name: 'list_assignees',
    write: false,
    description:
      'List who issues can be assigned to: the people in the workspace and the agents, each with how many issues they hold. To assign, pass `assignee` ("me" for the person you act for, or a name) to create_issue / update_issue; null unassigns. list_issues takes `assignee` too ("none" = unassigned).',
    // Without the pictures: base64 only the web can use, big enough to crowd out the people.
    run: async (_args, ctx) => (await listAssignees(ctx)).map(({ image: _image, ...a }) => a),
  }),

  tool({
    name: 'create_agent',
    write: true,
    description:
      'Add an agent that issues can be assigned to (e.g. "Claude", "Local Llama"). Assigning to an unknown name in create_issue / update_issue does this too. Returns the existing one if the name is taken.',
    input: { name: z.string().trim().min(1).max(60) },
    run: async ({ name }, ctx) => await createAgent(name, ctx),
  }),

  tool({
    name: 'set_reminder',
    write: true,
    description:
      'Remind the person you act for about an issue: at `remindAt` it shows up in their inbox ("You asked to be reminded about this issue"). Replaces their pending reminder on it. `remindAt` is an ISO 8601 date-time with an offset, in the future. get_issue shows the pending one as `reminder`.',
    input: setReminderInput.shape,
    run: async ({ ref, remindAt }, ctx) => await setReminder(ref, new Date(remindAt), ctx),
  }),

  tool({
    name: 'clear_reminder',
    write: true,
    description: 'Cancel the pending reminder the person you act for has on an issue.',
    input: { ref: issueRef },
    run: async ({ ref }, ctx) => {
      await clearReminder(ref, ctx);
      return { ok: true };
    },
  }),

  tool({
    name: 'list_triage',
    write: false,
    description:
      'List the triage queues: issues waiting for the owner to accept, decline, mark as duplicate or snooze, grouped by team, newest first. The workspace triage (unrouted issues, with no team yet) comes first. Filter by team key; snoozed issues are left out unless includeSnoozed.',
    input: listTriageInput.shape,
    run: async (args, ctx) =>
      (await listTriage(args, ctx)).map((g) => ({
        team: g.team.key,
        unrouted: g.team.kind === 'intake',
        issues: g.issues.map((i) => ({ ...summarize(i), snoozed: i.snoozed })),
      })),
  }),

  tool({
    name: 'accept_issue',
    write: true,
    description:
      "Accept an issue in triage into its team's workflow (the team's default status), with an optional comment. An unrouted issue needs `teamKey`: it is moved there and accepted.",
    input: acceptIssueInput.shape,
    run: async ({ ref, ...rest }, ctx) => summarize(await acceptIssue(ref, rest, ctx)),
  }),

  tool({
    name: 'decline_issue',
    write: true,
    description:
      'Decline an issue in triage: it is canceled, with an optional comment saying why. To mark it as a duplicate instead, use add_relation with kind duplicateOf.',
    input: declineIssueInput.shape,
    run: async ({ ref, ...rest }, ctx) => summarize(await declineIssue(ref, rest, ctx)),
  }),

  tool({
    name: 'route_issue',
    write: true,
    description:
      "Route an issue in triage (usually an unrouted one) to a team: it gets that team's next identifier (the old one still resolves) and lands in that team's triage, or in its default status with accept: true or when the team has triage off.",
    input: routeIssueInput.shape,
    run: async ({ ref, ...rest }, ctx) => summarize(await routeIssue(ref, rest, ctx)),
  }),

  tool({
    name: 'snooze_issue',
    write: true,
    description:
      'Snooze an issue in triage: hidden from the queue until `until` (ISO 8601 with an offset, in the future) or until something new happens to it, whichever comes first.',
    input: snoozeIssueInput.shape,
    run: async ({ ref, until }, ctx) => {
      await snoozeIssue(ref, new Date(until), ctx);
      return { ok: true };
    },
  }),

  tool({
    name: 'unsnooze_issue',
    write: true,
    description: 'Bring a snoozed triage issue back into its queue now.',
    input: { ref: issueRef },
    run: async ({ ref }, ctx) => {
      await unsnoozeIssue(ref, ctx);
      return { ok: true };
    },
  }),

  tool({
    name: 'get_triage_status',
    write: false,
    description:
      'Where triage is on and how much is waiting: whether the workspace triage (unrouted issues) is on and its key, the teams with triage on, and the number of unsnoozed issues waiting in each queue and in all.',
    input: {},
    run: async (_args, ctx) => {
      const [counts, workspace] = await Promise.all([triageCounts(ctx), getWorkspaceTriage(ctx)]);
      const keyOf = new Map(
        [...(workspace.team ? [workspace.team] : []), ...(await listTeams(ctx))].map((t) => [
          t.id,
          t.key,
        ]),
      );
      return {
        workspace: { enabled: workspace.enabled, key: workspace.team?.key ?? null },
        teams: counts.teamKeys,
        waiting: {
          total: counts.total,
          byTeam: Object.fromEntries(
            Object.entries(counts.byTeam).map(([id, n]) => [keyOf.get(id) ?? id, n]),
          ),
        },
      };
    },
  }),

  tool({
    name: 'set_team_triage',
    write: true,
    description:
      "Turn a team's triage on or off. On adds a Triage status (a no-op when it has one): issues from MCP, webhooks and connectors then wait there for the owner. Off removes it; issues still waiting move to `replacement` (a status name of the team), by default the team\'s default status (Backlog).",
    input: {
      teamKey: z.string().trim().min(1),
      enabled: z.boolean(),
      replacement: z
        .string()
        .trim()
        .min(1)
        .optional()
        .describe('Turning off: the status waiting issues move to'),
    },
    run: async ({ teamKey, enabled, replacement }, ctx) => {
      const team = await resolveTeam(db, { teamKey }, ctx);
      if (enabled) await enableTriage(team.id, ctx);
      else {
        const repl = replacement ? (await statusIn(teamKey, replacement, ctx)).state.id : undefined;
        await disableTriage(team.id, repl, ctx);
      }
      return { team: team.key, triage: enabled };
    },
  }),

  tool({
    name: 'set_workspace_triage',
    write: true,
    description:
      'Turn the workspace triage on or off: one queue above the teams for issues created without a team, which the owner routes to a team. On creates its intake team with `key` (e.g. "IN"; reused from before when it existed); off is refused while unrouted issues are waiting.',
    input: {
      enabled: z.boolean(),
      key: z.string().trim().min(1).optional().describe('Turning on for the first time: its key'),
    },
    run: async ({ enabled, key }, ctx) => {
      if (enabled) await enableWorkspaceTriage({ key }, ctx);
      else await disableWorkspaceTriage(ctx);
      const ws = await getWorkspaceTriage(ctx);
      return { enabled: ws.enabled, key: ws.team?.key ?? null };
    },
  }),

  tool({
    name: 'get_triage_suggestions',
    write: false,
    description:
      'Model-made suggestions for an issue in triage: the team for an unrouted issue, labels to add and likely duplicates, each with a reason (computed the first time, then cached until its title, description or team changes; it can take a while with a local model). Returns `available: false` with a reason when there are none (not in triage, no model configured, or TRIAGE_SUGGESTIONS=off). To act on one, use route_issue, update_issue (labels) or add_relation (duplicateOf).',
    input: { ref: issueRef, refresh: z.boolean().optional().describe('Retry after a failure') },
    run: async ({ ref, refresh }, ctx) => {
      const s = await getSuggestions(ref, ctx, { refresh });
      if (!s.available || s.status === 'failed') return s;
      return {
        available: true,
        team: s.team && { key: s.team.key, name: s.team.name, reason: s.team.reason },
        labels: s.labels,
        duplicates: s.duplicates.map(({ identifier, title, reason }) => ({
          identifier,
          title,
          reason,
        })),
      };
    },
  }),

  tool({
    name: 'list_triage_rules',
    write: false,
    description:
      "List a triage queue's rules in the order they run: a team's (by key) or, without a team, the workspace triage's. Each has its conditions, actions (with the names of the teams, statuses, projects and assignees they point at), whether it is on, and its last conflict.",
    input: listTriageRulesInput.shape,
    run: async (args, ctx) => await listRules(args, ctx),
  }),

  tool({
    name: 'create_triage_rule',
    write: true,
    description:
      "Add a triage rule at the end of a queue's list: a team's (teamKey) or, without a team, the workspace triage's. Rules run when an issue enters that triage, top to bottom; every matching rule applies (labels add up; for priority, assignee, project and status the first rule wins); a route ends the list and runs the destination team's rules. Conditions are all-of, each any-of over its values: source (who created it: mcp, agent-chat, generic, user, a connector id), text (in title, description or either; case-insensitive), labels (any / none of the names), priority (0-4). Actions: route (teamKey), addLabels (names), priority, assignee (a name, \"me\", or null; never creates an agent), project (a name or null), accept (into the team's default status, or `state` by name; a workspace rule accepts only along with a route).",
    input: createTriageRuleInput.shape,
    run: async (args, ctx) => await createRule(args, ctx),
  }),

  tool({
    name: 'update_triage_rule',
    write: true,
    description:
      'Change a triage rule by id: its name, conditions or actions (each replaced whole, same shapes as create_triage_rule), or turn it on or off with `enabled`. There is no delete tool: turn a rule off instead (the owner can delete it in the app).',
    input: updateTriageRuleInput.shape,
    run: async (args, ctx) => await updateRule(args, ctx),
  }),

  tool({
    name: 'reorder_triage_rules',
    write: true,
    description:
      "Reorder a queue's triage rules (a team's by teamKey, or the workspace triage's without one). `ids` lists every rule of that queue once, in the new order.",
    input: reorderTriageRulesInput.shape,
    run: async (args, ctx) => await reorderRules(args, ctx),
  }),

  tool({
    name: 'list_projects',
    write: false,
    description: 'List projects. Filter by status (planned, started, paused, completed, canceled).',
    input: listProjectsInput.shape,
    run: async (args, ctx) => await listProjects(args, ctx),
  }),

  tool({
    name: 'get_project',
    write: false,
    description: 'Get one project by id.',
    input: { id: projectRef },
    run: async ({ id }, ctx) => await getProject(id, ctx),
  }),

  tool({
    name: 'create_project',
    write: true,
    description:
      'Create a project. Status defaults to "planned". Goal is a one-line desired outcome (max 200 chars); description is Markdown. Dates are fuzzy: YYYY-MM-DD, YYYY-MM, YYYY-Qn, YYYY-Hn or YYYY (results carry startResolution/targetResolution); the start must not be after the target.',
    input: createProjectInput.shape,
    run: async (args, ctx) => await createProject(args, ctx),
  }),

  tool({
    name: 'update_project',
    write: true,
    description:
      'Update a project. Omitted fields are unchanged; null (or an empty goal) clears description/goal/startDate/targetDate. Dates are fuzzy: YYYY-MM-DD, YYYY-MM, YYYY-Qn, YYYY-Hn or YYYY (results carry startResolution/targetResolution); the start must not be after the target.',
    input: { id: projectRef, ...updateProjectInput.shape },
    run: async ({ id, ...patch }, ctx) => await updateProject(id, patch, ctx),
  }),

  tool({
    name: 'list_next_actions',
    write: false,
    description:
      'List every started project with its goal and its next action: the first open issue (not backlog) — in-progress issues first, then by milestone order, priority, due date. nextAction is null when nothing is eligible (backlog counts backlog issues; parked counts unstarted issues whose targetDate period has not begun, which are not eligible until it does). Complete one with update_issue({ ref: nextAction.identifier, stateId: nextAction.doneStateId }); the next issue is promoted automatically.',
    input: {},
    run: async (_args, ctx) => await listNextActions(ctx),
  }),

  tool({
    name: 'list_project_activity',
    write: false,
    description:
      "List a project's activity feed, newest first: comments and project updates (health, body, progress). Each entry has kind ('comment' | 'update'), id, at, and row.",
    input: { projectId: projectRef },
    run: async ({ projectId }, ctx) => await listProjectActivity(projectId, ctx),
  }),

  tool({
    name: 'add_project_comment',
    write: true,
    description: "Add a comment to a project's activity feed.",
    input: addProjectCommentInput.shape,
    run: async (args, ctx) => await addProjectComment(args, ctx),
  }),

  tool({
    name: 'post_project_update',
    write: true,
    description:
      "Post a project update: health (on_track, at_risk, off_track) and a body (may be empty). The project's progress (% of non-canceled issues completed) is recorded automatically.",
    input: postProjectUpdateInput.shape,
    run: async (args, ctx) => await postProjectUpdate(args, ctx),
  }),

  tool({
    name: 'list_milestones',
    write: false,
    description:
      "List a project's milestones in their manual order, each with progress (completed / total non-canceled issues).",
    input: { projectId: projectRef },
    run: async ({ projectId }, ctx) => await listMilestones(projectId, ctx),
  }),

  tool({
    name: 'create_milestone',
    write: true,
    description:
      "Create a milestone at the end of a project's milestone list. Target date is YYYY-MM-DD. Assign issues to it with update_issue({ milestoneId }).",
    input: createMilestoneInput.shape,
    run: async (args, ctx) => await createMilestone(args, ctx),
  }),

  tool({
    name: 'update_milestone',
    write: true,
    description:
      'Update a milestone. Omitted fields are unchanged; null clears description/targetDate.',
    input: { id: milestoneRef, ...updateMilestoneInput.shape },
    run: async ({ id, ...patch }, ctx) => await updateMilestone(id, patch, ctx),
  }),

  tool({
    name: 'reorder_milestones',
    write: true,
    description:
      "Set the order of a project's milestones. `ids` must list every milestone of the project exactly once, in the new order (get them from list_milestones).",
    input: reorderMilestonesInput.shape,
    run: async (args, ctx) => {
      await reorderMilestones(args, ctx);
      return await listMilestones(args.projectId, ctx);
    },
  }),

  // Initiatives: goals above projects. No delete tool (deleting is web-only).
  tool({
    name: 'list_initiatives',
    write: false,
    description:
      "List initiatives (goals that group projects), with each one's progress and project count. Filter by status (proposed, planned, active, completed, canceled), by team (includes sub-teams), or by projectId (the initiatives a project belongs to).",
    input: listInitiativesInput.shape,
    run: async (args, ctx) => await listInitiatives(args, ctx),
  }),

  tool({
    name: 'get_initiative',
    write: false,
    description:
      'Get one initiative by id, with its labels, its projects (each with progress) and its overall progress.',
    input: { id: initiativeRef },
    run: async ({ id }, ctx) => await getInitiative(id, ctx),
  }),

  tool({
    name: 'create_initiative',
    write: true,
    description:
      'Create an initiative. Status defaults to "planned", priority to 0 (1 urgent … 4 low). Description is Markdown. Dates are fuzzy: YYYY-MM-DD, YYYY-MM, YYYY-Qn, YYYY-Hn or YYYY (results carry startResolution/targetResolution); the start must not be after the target. Team by teamId or teamKey (optional). Labels are initiative labels by name (created if new, separate from issue labels). projectIds links existing projects.',
    input: createInitiativeInput.shape,
    run: async (args, ctx) => await createInitiative(args, ctx),
  }),

  tool({
    name: 'update_initiative',
    write: true,
    description:
      'Update an initiative. Omitted fields are unchanged; null clears description/startDate/targetDate/teamId; labels replaces the whole set. Use add/remove_project_to/from_initiative for projects. Dates are fuzzy: YYYY-MM-DD, YYYY-MM, YYYY-Qn, YYYY-Hn or YYYY (results carry startResolution/targetResolution); the start must not be after the target.',
    input: { id: initiativeRef, ...updateInitiativeInput.shape },
    run: async ({ id, ...patch }, ctx) => await updateInitiative(id, patch, ctx),
  }),

  tool({
    name: 'add_project_to_initiative',
    write: true,
    description:
      'Add a project to an initiative (a project can be in several). Adding one that is already there changes nothing.',
    input: initiativeProjectInput.shape,
    run: async (args, ctx) => await addProjectToInitiative(args, ctx),
  }),

  tool({
    name: 'remove_project_from_initiative',
    write: true,
    description: 'Remove a project from an initiative. The project and its issues are unchanged.',
    input: initiativeProjectInput.shape,
    run: async (args, ctx) => await removeProjectFromInitiative(args, ctx),
  }),

  tool({
    name: 'list_checklist',
    write: false,
    description:
      "List the Checklist page's items, oldest first, each { id, text, done, createdAt }. These are quick checkboxes, not issues.",
    run: async (_args, ctx) => await listChecklist(ctx),
  }),

  tool({
    name: 'add_checklist_item',
    write: true,
    description:
      'Add one item to the Checklist page (a quick checkbox, not an issue; use create_issue for a task with a team, status or due date). Returns the item.',
    input: { text: checklistText },
    run: async ({ text }, ctx) => await addChecklistItem({ text }, ctx),
  }),

  tool({
    name: 'set_checklist_item_done',
    write: true,
    description: 'Check or uncheck a Checklist item by id (from list_checklist). Returns the item.',
    input: { id: z.uuid(), done: z.boolean() },
    run: async ({ id, done }, ctx) => await setChecklistItemDone(id, done, ctx),
  }),

  tool({
    name: 'update_checklist_item',
    write: true,
    description: 'Reword a Checklist item by id (from list_checklist). Returns the item.',
    input: { id: z.uuid(), text: checklistText },
    run: async ({ id, text }, ctx) => await updateChecklistItem(id, text, ctx),
  }),

  tool({
    name: 'delete_checklist_item',
    write: true,
    description:
      'Delete a Checklist item by id (from list_checklist). This is permanent. To mark it finished, use set_checklist_item_done instead. Returns { id }, also when it was already gone.',
    input: { id: z.uuid() },
    run: async ({ id }, ctx) => {
      await removeChecklistItems([id], ctx);
      return { id };
    },
  }),
];
