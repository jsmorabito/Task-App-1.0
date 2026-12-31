import { fuzzyResolution, isFuzzyToken } from '@task-app/shared/fuzzy-date';
import { z } from 'zod';

// Shared by tRPC and MCP so both accept exactly the same shapes.

export const priority = z.number().int().min(0).max(4);
const dateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');
// 24-hour local wall-clock time, no timezone — only meaningful alongside a dueDate.
const timeString = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected HH:mm');
/**
 * A fuzzy date (Linear's start/target dates): `2026-10-15`, `2026-11`, `2026-Q4`, `2026-H2` or `2026`.
 * A plain `YYYY-MM-DD` is day resolution, so exact dates keep working.
 */
export const fuzzyToken = z
  .string()
  .refine(isFuzzyToken, 'Expected YYYY-MM-DD, YYYY-MM, YYYY-Qn, YYYY-Hn or YYYY');
/** An issue's target: a fuzzy date coarser than a day (an exact day is what `dueDate` is for). */
export const issueTargetToken = fuzzyToken.refine(
  (t) => !isFuzzyToken(t) || fuzzyResolution(t) !== 'day',
  'An issue target is a month, quarter, half-year or year (YYYY-MM, YYYY-Qn, YYYY-Hn, YYYY); use dueDate for a day',
);
/** Who an issue is assigned to: "me" (the owner), a person's or agent's name, or an assignee id. */
export const assigneeName = z.string().trim().min(1).max(60);
/** An issue uuid or its identifier, e.g. "TSK-12". */
export const issueRef = z.string().min(1);
const labelNames = z.array(z.string().trim().min(1));
export const projectStatusValue = z.enum(['planned', 'started', 'paused', 'completed', 'canceled']);
export const projectHealthValue = z.enum(['on_track', 'at_risk', 'off_track']);
/** A project has no identifier scheme (unlike issues) — always a uuid. */
export const projectRef = z.uuid();
export const milestoneRef = z.uuid();

export const createIssueInput = z.object({
  // Team: by id or key. Without one: the workspace triage (unrouted) while it is on, else the
  // first team.
  teamId: z.uuid().optional(),
  teamKey: z.string().optional(),
  title: z.string().trim().min(1),
  description: z.string().optional(),
  // Status: by id or by name (e.g. "In Progress"). Defaults to the team's Triage when the team has
  // triage on and the issue comes from outside (not the owner) or `triage` is set; else to the
  // team's first "backlog" state.
  stateId: z.uuid().optional(),
  state: z.string().optional(),
  // Created from a Triage view: start in the team's triage like an outside issue would.
  triage: z.boolean().optional(),
  priority: priority.optional(),
  // "me" (the owner) or an agent's name; an unknown name creates the agent.
  assignee: assigneeName.optional(),
  projectId: z.uuid().optional(),
  // Must be a milestone of `projectId`; given alone, it also puts the issue in its project.
  milestoneId: z.uuid().optional(),
  parentRef: issueRef.optional(),
  dueDate: dateString.optional(),
  dueTime: timeString.optional(),
  // Roughly when: a month, quarter, half-year or year token. Independent of dueDate.
  targetDate: issueTargetToken.optional(),
  estimate: z.number().int().optional(),
  labels: labelNames.optional(),
});
export type CreateIssueInput = z.infer<typeof createIssueInput>;

// `null` clears a nullable field; leaving a field out leaves it unchanged.
/** The web's only (services/description-base.ts): not part of what Claude is offered. */
export const descriptionBase = { descriptionBase: z.string().nullable().optional() };

export const updateIssueInput = z.object({
  // Moves the issue to another team (by id or key): it gets that team's next identifier (the old
  // one keeps resolving), the status of the same name or type there, and that team's labels.
  teamId: z.uuid().optional(),
  teamKey: z.string().optional(),
  title: z.string().trim().min(1).optional(),
  description: z.string().nullable().optional(),
  stateId: z.uuid().optional(),
  state: z.string().optional(),
  priority: priority.optional(),
  // "me" or an agent's name; `null` unassigns.
  assignee: assigneeName.nullable().optional(),
  projectId: z.uuid().nullable().optional(),
  // Given alone, also moves the issue into the milestone's project. Changing the project without
  // this clears a milestone that no longer fits.
  milestoneId: z.uuid().nullable().optional(),
  // Makes the issue a sub-issue of this one (uuid or identifier); `null` detaches it.
  parentRef: issueRef.nullable().optional(),
  dueDate: dateString.nullable().optional(),
  // Cleared automatically when dueDate is cleared. Setting it requires dueDate to be set already
  // or in the same patch — the service layer rejects a time with no date.
  dueTime: timeString.nullable().optional(),
  targetDate: issueTargetToken.nullable().optional(),
  estimate: z.number().int().nullable().optional(),
  // Replaces the issue's labels.
  labels: labelNames.optional(),
});
export type UpdateIssueInput = z.infer<typeof updateIssueInput>;

// "These issues, in this order, are the column for `dueDate`" — the week board's drop.
export const placeIssuesInput = z.object({
  dueDate: dateString.nullable(),
  ids: z.array(z.uuid()).min(1).max(500),
});
export type PlaceIssuesInput = z.infer<typeof placeIssuesInput>;

export const listIssuesInput = z.object({
  teamId: z.uuid().optional(),
  teamKey: z.string().optional(),
  // With a team: also its sub-teams' issues, at any depth (default true, as in Linear).
  includeSubTeams: z.boolean().optional(),
  // State name, case-insensitive.
  status: z.string().optional(),
  // Issues in triage are left out unless this is 'triage' or `includeTriage` is set (like Linear).
  stateType: z
    .enum(['triage', 'backlog', 'unstarted', 'started', 'completed', 'canceled'])
    .optional(),
  includeTriage: z.boolean().optional(),
  projectId: z.uuid().optional(),
  milestoneId: z.uuid().optional(),
  // "me" or an agent's name; "none" = unassigned.
  assignee: z.string().optional(),
  // Substring match on title.
  query: z.string().optional(),
  limit: z.number().int().min(1).max(500).optional(),
});
export type ListIssuesInput = z.infer<typeof listIssuesInput>;

// One line, trimmed; an empty goal is stored as none (services/projects.ts).
const projectGoal = z
  .string()
  .trim()
  .max(200)
  .regex(/^[^\r\n]*$/, 'The goal is a single line');

export const createProjectInput = z.object({
  name: z.string().trim().min(1),
  description: z.string().optional(),
  goal: projectGoal.optional(),
  status: projectStatusValue.optional(),
  startDate: fuzzyToken.optional(),
  targetDate: fuzzyToken.optional(),
});
export type CreateProjectInput = z.infer<typeof createProjectInput>;

// `null` clears a nullable field; leaving a field out leaves it unchanged.
export const updateProjectInput = z.object({
  name: z.string().trim().min(1).optional(),
  description: z.string().nullable().optional(),
  goal: projectGoal.nullable().optional(),
  status: projectStatusValue.optional(),
  startDate: fuzzyToken.nullable().optional(),
  targetDate: fuzzyToken.nullable().optional(),
});
export type UpdateProjectInput = z.infer<typeof updateProjectInput>;

// Next actions' quick-add: the service picks the team and an unstarted status.
export const addProjectIssueInput = z.object({
  projectId: projectRef,
  title: z.string().trim().min(1),
});
export type AddProjectIssueInput = z.infer<typeof addProjectIssueInput>;

export const listProjectsInput = z.object({
  status: projectStatusValue.optional(),
});
export type ListProjectsInput = z.infer<typeof listProjectsInput>;

export const createMilestoneInput = z.object({
  projectId: projectRef,
  name: z.string().trim().min(1),
  description: z.string().optional(),
  targetDate: dateString.optional(),
});
export type CreateMilestoneInput = z.infer<typeof createMilestoneInput>;

// `null` clears a nullable field; leaving a field out leaves it unchanged. A milestone can't change
// project (its issues would all break the milestone-in-project rule).
export const updateMilestoneInput = z.object({
  name: z.string().trim().min(1).optional(),
  description: z.string().nullable().optional(),
  targetDate: dateString.nullable().optional(),
});
export type UpdateMilestoneInput = z.infer<typeof updateMilestoneInput>;

// "These are the project's milestones, in this order" — the full list, so a stale client fails
// instead of producing an order nobody chose.
export const reorderMilestonesInput = z.object({
  projectId: projectRef,
  ids: z.array(milestoneRef).min(1).max(500),
});
export type ReorderMilestonesInput = z.infer<typeof reorderMilestonesInput>;

export const projectActivityRef = z.uuid();

export const addProjectCommentInput = z.object({
  projectId: projectRef,
  body: z.string().trim().min(1),
});
export type AddProjectCommentInput = z.infer<typeof addProjectCommentInput>;

// The body may be empty: the health and the progress snapshot alone are a valid update.
export const postProjectUpdateInput = z.object({
  projectId: projectRef,
  health: projectHealthValue,
  body: z.string().trim().default(''),
});
export type PostProjectUpdateInput = z.infer<typeof postProjectUpdateInput>;

export const recurrenceUnitValue = z.enum(['day', 'week', 'month', 'year']);
export type RecurrenceUnit = z.infer<typeof recurrenceUnitValue>;
export const recurringIssueRef = z.uuid();

export const createRecurringIssueInput = z.object({
  teamId: z.uuid().optional(),
  teamKey: z.string().optional(),
  title: z.string().trim().min(1),
  description: z.string().optional(),
  priority: priority.optional(),
  assignee: assigneeName.optional(),
  projectId: z.uuid().optional(),
  milestoneId: z.uuid().optional(),
  labels: labelNames.optional(),
  // The first date an issue is spawned for; also the template's schedule anchor.
  firstDueDate: dateString,
  intervalCount: z.number().int().positive(),
  intervalUnit: recurrenceUnitValue,
});
export type CreateRecurringIssueInput = z.infer<typeof createRecurringIssueInput>;

// `null` clears a nullable field; leaving a field out leaves it unchanged. No `firstDueDate` here —
// it only ever sets the initial schedule; editing the schedule means the interval, or resuming after
// a pause (which itself moves `nextRunAt`, in the service layer, not from client input).
export const updateRecurringIssueInput = z.object({
  title: z.string().trim().min(1).optional(),
  description: z.string().nullable().optional(),
  priority: priority.optional(),
  assignee: assigneeName.nullable().optional(),
  projectId: z.uuid().nullable().optional(),
  milestoneId: z.uuid().nullable().optional(),
  labels: labelNames.optional(),
  intervalCount: z.number().int().positive().optional(),
  intervalUnit: recurrenceUnitValue.optional(),
  active: z.boolean().optional(),
});
export type UpdateRecurringIssueInput = z.infer<typeof updateRecurringIssueInput>;

export const initiativeStatusValue = z.enum([
  'proposed',
  'planned',
  'active',
  'completed',
  'canceled',
]);
/** Initiatives have no identifier scheme (like projects) — always a uuid. */
export const initiativeRef = z.uuid();

export const createInitiativeInput = z.object({
  name: z.string().trim().min(1),
  description: z.string().optional(),
  status: initiativeStatusValue.optional(),
  priority: priority.optional(),
  startDate: fuzzyToken.optional(),
  targetDate: fuzzyToken.optional(),
  // Owning team, by id or key. Optional: an initiative can belong to no team.
  teamId: z.uuid().optional(),
  teamKey: z.string().optional(),
  // Initiative labels by name (app-wide, created on first use; not issue labels).
  labels: labelNames.optional(),
  projectIds: z.array(projectRef).optional(),
});
export type CreateInitiativeInput = z.infer<typeof createInitiativeInput>;

// `null` clears a nullable field; leaving a field out leaves it unchanged.
export const updateInitiativeInput = z.object({
  name: z.string().trim().min(1).optional(),
  description: z.string().nullable().optional(),
  status: initiativeStatusValue.optional(),
  priority: priority.optional(),
  startDate: fuzzyToken.nullable().optional(),
  targetDate: fuzzyToken.nullable().optional(),
  teamId: z.uuid().nullable().optional(),
  teamKey: z.string().optional(),
  // Replaces the initiative's labels.
  labels: labelNames.optional(),
});
export type UpdateInitiativeInput = z.infer<typeof updateInitiativeInput>;

export const listInitiativesInput = z.object({
  status: initiativeStatusValue.optional(),
  // With a team: also its sub-teams' initiatives, as issue lists do.
  teamId: z.uuid().optional(),
  teamKey: z.string().optional(),
  // Only the initiatives this project belongs to.
  projectId: projectRef.optional(),
});
export type ListInitiativesInput = z.infer<typeof listInitiativesInput>;

export const initiativeProjectInput = z.object({
  initiativeId: initiativeRef,
  projectId: projectRef,
});
export type InitiativeProjectInput = z.infer<typeof initiativeProjectInput>;

/** `remindAt` is an ISO 8601 date-time with an offset (`2026-10-01T09:00:00-04:00` or `…Z`). */
export const setReminderInput = z.object({
  ref: issueRef,
  remindAt: z.iso.datetime({ offset: true }),
});

/** Linear's "Add link…". `url` may omit the scheme ("example.com" → https://example.com). */
export const addIssueResourceInput = z.object({
  ref: issueRef,
  url: z.string().trim().min(1).max(2048),
  // Omitted: the page's own title.
  title: z.string().max(200).optional(),
});
export type AddIssueResourceInput = z.infer<typeof addIssueResourceInput>;

export const addImageInput = z.object({
  ref: issueRef
    .optional()
    .describe('An issue: the image is also added at the end of its description'),
  // Base64 of 10 MB; the real limit is checked on the bytes.
  data: z.string().min(1).max(14_000_000).optional().describe('The file as base64'),
  url: z.string().trim().min(1).max(2048).optional().describe('A public address of the image'),
  alt: z.string().max(200).optional().describe('What it shows, in a few words'),
});
export type AddImageInput = z.infer<typeof addImageInput>;

export const updateIssueResourceInput = z.object({
  id: z.uuid(),
  // Empty: show the URL.
  title: z.string().max(200).nullable(),
});
export type UpdateIssueResourceInput = z.infer<typeof updateIssueResourceInput>;

/** Linear's "Mark as": `kind` reads from `ref`'s side ("`ref` is blocked by `otherRef`"). */
export const relationKind = z.enum(['blockedBy', 'blocking', 'related', 'duplicateOf']);
export const addRelationInput = z.object({
  ref: issueRef,
  kind: relationKind,
  otherRef: issueRef,
});
export type AddRelationInput = z.infer<typeof addRelationInput>;

/** Two issues have at most one relation, so the pair names it. */
export const removeRelationInput = z.object({ ref: issueRef, otherRef: issueRef });
export type RemoveRelationInput = z.infer<typeof removeRelationInput>;

// Triage (services/triage.ts). Comments are optional; `teamKey` on accept routes an unrouted issue.
const triageComment = z.string().max(10_000).optional();
export const acceptIssueInput = z.object({
  ref: issueRef,
  comment: triageComment,
  teamKey: z.string().trim().min(1).optional(),
});
export const declineIssueInput = z.object({ ref: issueRef, comment: triageComment });
export const routeIssueInput = z.object({
  ref: issueRef,
  teamKey: z.string().trim().min(1),
  // Into the team's workflow (its default status) instead of its triage.
  accept: z.boolean().optional(),
  comment: triageComment,
});
export const snoozeIssueInput = z.object({
  ref: issueRef,
  until: z.iso.datetime({ offset: true }),
});
export const listTriageInput = z.object({
  teamKey: z.string().trim().min(1).optional(),
  includeSnoozed: z.boolean().optional(),
});

// Triage rules (services/triage-rules.ts). The web sends ids; MCP sends names (team key, status,
// project, assignee), resolved on save. Labels are names either way: they resolve per team.
const ruleValues = z.array(z.string().trim().min(1).max(200)).min(1).max(50);
export const triageConditionInput = z.discriminatedUnion('field', [
  z.object({ field: z.literal('source'), anyOf: ruleValues }),
  z.object({
    field: z.literal('text'),
    in: z.enum(['title', 'description', 'either']).default('either'),
    anyOf: ruleValues,
  }),
  z.object({
    field: z.literal('labels'),
    op: z.enum(['any', 'none']).default('any'),
    anyOf: ruleValues,
  }),
  z.object({ field: z.literal('priority'), anyOf: z.array(priority).min(1).max(5) }),
]);
export type TriageConditionInput = z.infer<typeof triageConditionInput>;
export const triageActionInput = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('route'),
    teamId: z.uuid().optional(),
    teamKey: z.string().trim().min(1).optional(),
  }),
  z.object({ type: z.literal('addLabels'), names: ruleValues }),
  z.object({ type: z.literal('priority'), value: priority }),
  // null (or "none") unassigns.
  z.object({
    type: z.literal('assignee'),
    assigneeId: z.uuid().nullable().optional(),
    assignee: z.string().trim().min(1).nullable().optional(),
  }),
  z.object({
    type: z.literal('project'),
    projectId: z.uuid().nullable().optional(),
    project: z.string().trim().min(1).nullable().optional(),
  }),
  // Into the team's default status, or a named one of the rule's team.
  z.object({
    type: z.literal('accept'),
    stateId: z.uuid().optional(),
    state: z.string().trim().min(1).optional(),
  }),
]);
export type TriageActionInput = z.infer<typeof triageActionInput>;
const ruleBody = {
  name: z.string().trim().min(1).max(100),
  conditions: z.array(triageConditionInput).max(20),
  actions: z.array(triageActionInput).min(1, 'A rule needs at least one action').max(20),
  enabled: z.boolean(),
};
// The queue: a team by id or key; neither = the workspace triage's rules.
const ruleQueue = { teamId: z.uuid().optional(), teamKey: z.string().trim().min(1).optional() };
export const listTriageRulesInput = z.object(ruleQueue);
export const createTriageRuleInput = z.object({
  ...ruleQueue,
  ...ruleBody,
  conditions: ruleBody.conditions.default([]),
  enabled: ruleBody.enabled.optional(),
});
export type CreateTriageRuleInput = z.infer<typeof createTriageRuleInput>;
export const updateTriageRuleInput = z.object({
  id: z.uuid(),
  name: ruleBody.name.optional(),
  conditions: ruleBody.conditions.optional(),
  actions: ruleBody.actions.optional(),
  enabled: z.boolean().optional(),
});
export type UpdateTriageRuleInput = z.infer<typeof updateTriageRuleInput>;
export const reorderTriageRulesInput = z.object({
  ...ruleQueue,
  ids: z.array(z.uuid()).min(1),
});
