import type { SidebarEntry } from '@task-app/shared/sidebar';
import { relations, sql } from 'drizzle-orm';
import {
  boolean,
  check,
  customType,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';

const id = () => uuid('id').primaryKey().defaultRandom();
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

/**
 * Groups of people whose work is kept apart: nothing in one is visible from another. Rows without a
 * `workspace_id` (statuses, labels, comments, rules, …) belong to the parent they hang off. The
 * column never gets a default: a forgotten one must fail, not file the row in the wrong workspace.
 * The first workspace has a fixed id (`FIRST_WORKSPACE`, services/scope.ts).
 */
export const workspaces = pgTable('workspaces', {
  id: id(),
  // In every address of the workspace, so it never changes.
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  createdAt: createdAt(),
});

const workspaceId = () =>
  uuid('workspace_id')
    .notNull()
    .references(() => workspaces.id);

/**
 * Whose row this is, in a table of personal things (inbox marks, favorites, chats, …): nobody else sees
 * it, whatever their role. No default, like `workspace_id`.
 */
const personId = () =>
  uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' });

// Same category model as Linear: every workflow state belongs to one of these types,
// so "done"/"active" logic never depends on what a team names its states.
// `triage` (Linear's) is optional: a team has triage on exactly when it has a status of that type.
export const stateType = pgEnum('state_type', [
  'triage',
  'backlog',
  'unstarted',
  'started',
  'completed',
  'canceled',
]);
export const teamKind = pgEnum('team_kind', ['team', 'intake']);
export const projectStatus = pgEnum('project_status', [
  'planned',
  'started',
  'paused',
  'completed',
  'canceled',
]);
export const projectHealth = pgEnum('project_health', ['on_track', 'at_risk', 'off_track']);
export const relationType = pgEnum('relation_type', ['blocks', 'duplicate', 'related']);
export const recurrenceUnit = pgEnum('recurrence_unit', ['day', 'week', 'month', 'year']);
// Linear's initiative statuses (not project_status: no "paused", and "active" rather than "started").
// Fuzzy dates (Linear's start/target dates): the period a date column names. The column holds an
// anchor — a start on its period's first day, a target on its last — so SQL sorts and compares plain
// dates; `@task-app/shared/fuzzy-date` converts to and from the `2026-Q4`-style token at the service
// boundary.
export const dateResolution = pgEnum('date_resolution', [
  'day',
  'month',
  'quarter',
  'half',
  'year',
]);
export const initiativeStatus = pgEnum('initiative_status', [
  'proposed',
  'planned',
  'active',
  'completed',
  'canceled',
]);

export const teams = pgTable(
  'teams',
  {
    id: id(),
    workspaceId: workspaceId(),
    // Short prefix for issue identifiers, e.g. "TSK" -> TSK-12. Unique in its workspace.
    key: text('key').notNull(),
    name: text('name').notNull(),
    // A lucide icon name ("rocket"); null = the key's first letter on a tile.
    icon: text('icon'),
    // Linear's sub-teams: a team nested under another (at most 5 levels, no cycles — enforced in
    // services/teams.ts). A parent's views include its sub-teams' issues, and a sub-team's issues can
    // use its ancestors' labels.
    parentId: uuid('parent_id').references((): AnyPgColumn => teams.id, { onDelete: 'set null' }),
    // Incremented inside the create-issue transaction to hand out issue numbers.
    issueCounter: integer('issue_counter').notNull().default(0),
    // 'intake' = the workspace triage's built-in team (at most one per
    // workspace; services/triage.ts): unrouted
    // issues wait in it. It is hidden from team lists and never nested, defaulted to or moved into.
    kind: teamKind('kind').notNull().default('team'),
    createdAt: createdAt(),
  },
  (t) => [
    unique().on(t.workspaceId, t.key),
    // What the issues' composite foreign key points at.
    unique().on(t.id, t.workspaceId),
    uniqueIndex('teams_one_intake_idx')
      .on(t.workspaceId)
      .where(sql`${t.kind} = 'intake'`),
  ],
);

export const workflowStates = pgTable(
  'workflow_states',
  {
    id: id(),
    teamId: uuid('team_id')
      .notNull()
      .references(() => teams.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    type: stateType('type').notNull(),
    position: integer('position').notNull(),
    color: text('color').notNull().default('#8a919e'),
  },
  (t) => [unique().on(t.teamId, t.name)],
);

export const projects = pgTable('projects', {
  id: id(),
  workspaceId: workspaceId(),
  name: text('name').notNull(),
  description: text('description'),
  // One line: the desired outcome (shown with the project's next action), unlike the Markdown
  // description.
  goal: text('goal'),
  status: projectStatus('status').notNull().default('planned'),
  startDate: date('start_date'),
  startResolution: dateResolution('start_resolution').notNull().default('day'),
  targetDate: date('target_date'),
  targetResolution: dateResolution('target_resolution').notNull().default('day'),
  // In the trash: hidden everywhere but the Trash page and its own URL, restorable until
  // `purgeDeletedProjectsEverywhere()` removes it for good (services/projects.ts). Trashing detaches its
  // issues and recurring templates; `trashedLinks` remembers them so a restore puts them back.
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  trashedLinks: jsonb('trashed_links').$type<ProjectTrashedLinks>(),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/** What a trashed project had attached (each with its milestone), for `restoreProject()`. */
export type ProjectTrashedLinks = {
  issues: { id: string; milestoneId: string | null }[];
  recurring: { id: string; milestoneId: string | null }[];
};

// A checkpoint inside a project (Linear's project milestones). An issue's milestone must belong to
// the issue's project — enforced in services/issues.ts, not by a composite FK (see the
// add-project-milestones design: SET NULL on a composite key would also clear the project).
export const projectMilestones = pgTable(
  'project_milestones',
  {
    id: id(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description'),
    targetDate: date('target_date'),
    // Manual order within the project; `reorderMilestones()` numbers the whole list 1..n and
    // `createMilestone()` appends. Ties (concurrent creates) break on createdAt.
    sortOrder: real('sort_order').notNull().default(0),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('project_milestones_project_idx').on(t.projectId)],
);

// Linear's initiatives: a goal above projects. Projects link many-to-many (`initiativeProjects`);
// progress is derived from the linked projects' issues (services/initiatives.ts), never stored.
export const initiatives = pgTable('initiatives', {
  id: id(),
  workspaceId: workspaceId(),
  name: text('name').notNull(),
  // Markdown, like issue and project descriptions.
  description: text('description'),
  status: initiativeStatus('status').notNull().default('planned'),
  // Linear's convention, like issues: 0 none, 1 urgent, 2 high, 3 medium, 4 low.
  priority: integer('priority').notNull().default(0),
  startDate: date('start_date'),
  startResolution: dateResolution('start_resolution').notNull().default('day'),
  targetDate: date('target_date'),
  targetResolution: dateResolution('target_resolution').notNull().default('day'),
  // The owning team (Linear's team initiatives). Informational and a list filter only; deleting the
  // team leaves the initiative unowned.
  teamId: uuid('team_id').references(() => teams.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const initiativeProjects = pgTable(
  'initiative_projects',
  {
    initiativeId: uuid('initiative_id')
      .notNull()
      .references(() => initiatives.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.initiativeId, t.projectId] }),
    index('initiative_projects_project_idx').on(t.projectId),
  ],
);

// Initiative labels are one set per workspace, apart from the team-scoped issue `labels` (like Linear's).
// Names are unique regardless of case; `labelIdsForInitiative()` creates them on first use.
export const initiativeLabels = pgTable(
  'initiative_labels',
  {
    id: id(),
    workspaceId: workspaceId(),
    name: text('name').notNull(),
    color: text('color').notNull().default('#7c86ff'),
  },
  (t) => [uniqueIndex('initiative_labels_name_idx').on(t.workspaceId, sql`lower(${t.name})`)],
);

export const initiativeLabelLinks = pgTable(
  'initiative_label_links',
  {
    initiativeId: uuid('initiative_id')
      .notNull()
      .references(() => initiatives.id, { onDelete: 'cascade' }),
    labelId: uuid('label_id')
      .notNull()
      .references(() => initiativeLabels.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.initiativeId, t.labelId] })],
);

export const cycles = pgTable(
  'cycles',
  {
    id: id(),
    teamId: uuid('team_id')
      .notNull()
      .references(() => teams.id, { onDelete: 'cascade' }),
    number: integer('number').notNull(),
    name: text('name'),
    startsAt: date('starts_at').notNull(),
    endsAt: date('ends_at').notNull(),
  },
  (t) => [unique().on(t.teamId, t.number)],
);

export const labels = pgTable(
  'labels',
  {
    id: id(),
    teamId: uuid('team_id')
      .notNull()
      .references(() => teams.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    color: text('color').notNull().default('#7c86ff'),
    description: text('description'),
    // Linear's label groups: a group is a label that is never applied itself; its labels (one
    // level, same team) are mutually exclusive on an issue. Names share the team's namespace.
    isGroup: boolean('is_group').notNull().default(false),
    parentId: uuid('parent_id').references((): AnyPgColumn => labels.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [unique().on(t.teamId, t.name), index('labels_parent_idx').on(t.parentId)],
);

// People who can sign in (services/users.ts): one account, whatever workspaces it is in (`memberships`).
// Exactly one is the server owner, seeded by the migration; the rest join by invite. A person's name and
// picture live on their `assignees` rows, which are returned to clients — this table never is.
export const users = pgTable(
  'users',
  {
    id: id(),
    // null only for an owner who hasn't set one yet: they sign in with the password alone.
    email: text('email'),
    passwordHash: text('password_hash'),
    // Runs the server: the account OWNER_PASSWORD_HASH controls. Not a role in any workspace.
    isServerOwner: boolean('is_server_owner').notNull().default(false),
    // Part of every session cookie: raising it signs the person out everywhere.
    sessionVersion: integer('session_version').notNull().default(1),
    // Server owner only: the OWNER_PASSWORD_HASH last applied, so changing the setting resets the password
    // but restarting with the same one doesn't undo a password changed in the app.
    seedHash: text('seed_hash'),
    // Suspended everywhere (one workspace is `memberships.deactivated_at`). Rows are never deleted, so
    // names on old work keep resolving.
    suspendedAt: timestamp('suspended_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('users_email_idx').on(sql`lower(${t.email})`),
    uniqueIndex('users_one_server_owner_idx')
      .on(t.isServerOwner)
      .where(sql`${t.isServerOwner}`),
  ],
);

/** Who is in which workspace, and as what. Every request is checked against it. */
export const userRole = pgEnum('user_role', ['owner', 'admin', 'member']);
export const memberships = pgTable(
  'memberships',
  {
    workspaceId: workspaceId(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: userRole('role').notNull(),
    // Removed from this workspace. The row stays, so they can be let back in.
    deactivatedAt: timestamp('deactivated_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.userId] }),
    index('memberships_user_idx').on(t.userId),
    uniqueIndex('memberships_one_owner_idx')
      .on(t.workspaceId)
      .where(sql`${t.role} = 'owner'`),
  ],
);

/** Single-use invite and password-reset links (services/invites.ts). Only the token's hash is stored. */
export const accountLinkKind = pgEnum('account_link_kind', ['invite', 'reset']);
export const accountLinks = pgTable('account_links', {
  id: id(),
  kind: accountLinkKind('kind').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  // An invite's workspace, email and role; a reset has the account instead.
  workspaceId: uuid('workspace_id').references(() => workspaces.id),
  email: text('email'),
  role: userRole('role'),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
  createdAt: createdAt(),
});

// Who an issue can be assigned to: a person (one row per account
// and workspace) or an agent — Claude, a local
// model, anything that works through MCP. Names are unique across both
// in a workspace.
export const assigneeKind = pgEnum('assignee_kind', ['person', 'agent']);
export const assignees = pgTable(
  'assignees',
  {
    id: id(),
    workspaceId: workspaceId(),
    kind: assigneeKind('kind').notNull(),
    name: text('name').notNull(),
    // The account behind a person; null for an agent.
    userId: uuid('user_id').references(() => users.id),
    // A small picture (a resized `data:image/...` URL), for agents. Kept out of issue payloads:
    // the web reads it from the assignee list.
    image: text('image'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('assignees_name_idx').on(t.workspaceId, sql`lower(${t.name})`),
    unique().on(t.workspaceId, t.userId),
    check('assignees_person_has_user', sql`(${t.kind} = 'person') = (${t.userId} is not null)`),
  ],
);

export const issues = pgTable(
  'issues',
  {
    id: id(),
    // Its team's, copied because most queries start here; the foreign key below keeps them equal.
    workspaceId: uuid('workspace_id').notNull(),
    teamId: uuid('team_id').notNull(),
    number: integer('number').notNull(),
    title: text('title').notNull(),
    // Markdown. This is also what syncs to/from Obsidian.
    description: text('description'),
    stateId: uuid('state_id')
      .notNull()
      .references(() => workflowStates.id),
    // Linear's convention: 0 none, 1 urgent, 2 high, 3 medium, 4 low.
    priority: integer('priority').notNull().default(0),
    assigneeId: uuid('assignee_id').references(() => assignees.id, { onDelete: 'set null' }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    milestoneId: uuid('milestone_id').references(() => projectMilestones.id, {
      onDelete: 'set null',
    }),
    cycleId: uuid('cycle_id').references(() => cycles.id, { onDelete: 'set null' }),
    parentId: uuid('parent_id').references((): AnyPgColumn => issues.id, { onDelete: 'set null' }),
    estimate: integer('estimate'),
    dueDate: date('due_date'),
    // Local wall-clock 'HH:mm', no timezone — like `dueDate`, meaningless without it (cleared
    // whenever dueDate is). Only changes the calendar feed's event from all-day to timed.
    dueTime: text('due_time'),
    // Roughly when the owner means to do it (month/quarter/half/year — never a day; that's
    // `dueDate`). Independent of the due date; an unstarted issue whose target period hasn't begun
    // is parked in Next actions.
    targetDate: date('target_date'),
    targetResolution: dateResolution('target_resolution').notNull().default('day'),
    // Manual order within a day on the week board. 0 = never placed (sorts after placed issues);
    // `placeIssues()` numbers a whole column 1..n, and a due-date change resets it to 0.
    sortOrder: real('sort_order').notNull().default(0),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    canceledAt: timestamp('canceled_at', { withTimezone: true }),
    // In the trash (soft-deleted): hidden everywhere but the Trash page and its own URL, restorable
    // until `purgeDeletedIssuesEverywhere()` removes it for good (services/issues.ts).
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    // Snoozed in triage (services/triage.ts): hidden from the queue until `until`, or until a
    // comment/history row newer than `at` — evaluated at read time, no scheduler. Cleared when the
    // issue leaves triage.
    triageSnoozedUntil: timestamp('triage_snoozed_until', { withTimezone: true }),
    triageSnoozedAt: timestamp('triage_snoozed_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique().on(t.teamId, t.number),
    foreignKey({
      name: 'issues_team_workspace_fk',
      columns: [t.teamId, t.workspaceId],
      foreignColumns: [teams.id, teams.workspaceId],
    }).onDelete('cascade'),
    index('issues_workspace_idx').on(t.workspaceId),
    index('issues_state_idx').on(t.stateId),
    index('issues_assignee_idx').on(t.assigneeId),
    index('issues_project_idx').on(t.projectId),
    index('issues_milestone_idx').on(t.milestoneId),
    index('issues_parent_idx').on(t.parentId),
  ],
);

export const issueLabels = pgTable(
  'issue_labels',
  {
    issueId: uuid('issue_id')
      .notNull()
      .references(() => issues.id, { onDelete: 'cascade' }),
    labelId: uuid('label_id')
      .notNull()
      .references(() => labels.id, { onDelete: 'cascade' }),
    // When the label went on the issue (labels settings' "Last applied"). Null for rows from before
    // the column: unknown, not "just now".
    appliedAt: timestamp('applied_at', { withTimezone: true }).defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.issueId, t.labelId] })],
);

// A template for Linear-style recurring issues: the fields to stamp onto each spawned issue, plus
// a fixed-interval schedule. Never appears as an issue itself — services/recurring-issues.ts spawns
// real issues from it via createIssue(), and services/recurring-runtime.ts is the timer that checks
// nextRunAt. Milestone/project consistency is enforced the same way as on issues (service layer).
export const recurringIssues = pgTable(
  'recurring_issues',
  {
    id: id(),
    teamId: uuid('team_id')
      .notNull()
      .references(() => teams.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    description: text('description'),
    priority: integer('priority').notNull().default(0),
    assigneeId: uuid('assignee_id').references(() => assignees.id, { onDelete: 'set null' }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    milestoneId: uuid('milestone_id').references(() => projectMilestones.id, {
      onDelete: 'set null',
    }),
    intervalCount: integer('interval_count').notNull().default(1),
    intervalUnit: recurrenceUnit('interval_unit').notNull(),
    // Local-calendar date (like issues.dueDate) of the next issue to spawn.
    nextRunAt: date('next_run_at').notNull(),
    active: boolean('active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('recurring_issues_next_run_idx').on(t.nextRunAt),
    index('recurring_issues_project_idx').on(t.projectId),
    index('recurring_issues_milestone_idx').on(t.milestoneId),
  ],
);

export const recurringIssueLabels = pgTable(
  'recurring_issue_labels',
  {
    recurringIssueId: uuid('recurring_issue_id')
      .notNull()
      .references(() => recurringIssues.id, { onDelete: 'cascade' }),
    labelId: uuid('label_id')
      .notNull()
      .references(() => labels.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.recurringIssueId, t.labelId] })],
);

export const issueRelations = pgTable(
  'issue_relations',
  {
    id: id(),
    issueId: uuid('issue_id')
      .notNull()
      .references(() => issues.id, { onDelete: 'cascade' }),
    relatedIssueId: uuid('related_issue_id')
      .notNull()
      .references(() => issues.id, { onDelete: 'cascade' }),
    type: relationType('type').notNull(),
    // Who: 'user', 'mcp' — like `comments.source`.
    source: text('source').notNull().default('user'),
    createdAt: createdAt(),
  },
  // One row per relationship, in a canonical direction (`services/relations.ts`): `blocks` = the
  // issue blocks the related one, `duplicate` = the issue is a duplicate of it, `related` = the
  // pair in uuid order. A pair has at most one row; the service enforces it.
  (t) => [
    unique().on(t.issueId, t.relatedIssueId, t.type),
    index('issue_relations_related_idx').on(t.relatedIssueId),
  ],
);

export const comments = pgTable(
  'comments',
  {
    id: id(),
    issueId: uuid('issue_id')
      .notNull()
      .references(() => issues.id, { onDelete: 'cascade' }),
    body: text('body').notNull(),
    // 'user', or a connector id / 'mcp' when written by an integration.
    source: text('source').notNull().default('user'),
    // The person it was for; null = nobody (a webhook, an automation).
    userId: uuid('user_id').references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index('comments_issue_idx').on(t.issueId)],
);

const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' });

/**
 * Images in issue descriptions and comments (services/images.ts). The text refers to one as
 * `![alt](/files/<id>)`; nothing here says which text, so nothing has to be kept in step with it. The
 * workspace decides who may open it.
 */
export const issueImages = pgTable('issue_images', {
  id: id(),
  workspaceId: workspaceId(),
  mime: text('mime').notNull(),
  // Read only to serve the image.
  bytes: bytea('bytes').notNull(),
  // Since when no text refers to it, as the hourly cleanup found; null while some does.
  unusedSince: timestamp('unused_since', { withTimezone: true }),
  source: text('source').notNull(),
  userId: uuid('user_id').references(() => users.id),
  createdAt: createdAt(),
});

// A comment on a project, for its Activity tab. Same `source` convention as `comments`.
export const projectComments = pgTable(
  'project_comments',
  {
    id: id(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    body: text('body').notNull(),
    // 'user', or 'mcp' when written by Claude.
    source: text('source').notNull().default('user'),
    // The person it was for; null = nobody (a webhook, an automation).
    userId: uuid('user_id').references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index('project_comments_project_idx').on(t.projectId, t.createdAt)],
);

/**
 * A project update (Linear's "On track / At risk / Off track" post). `progress` is a snapshot taken
 * when it was posted: the % of the project's non-canceled issues that were completed. The previous
 * update's progress and time are copied onto the row (not joined at read time) so the delta stays
 * right after that earlier update is deleted.
 */
export const projectUpdates = pgTable(
  'project_updates',
  {
    id: id(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    health: projectHealth('health').notNull(),
    body: text('body').notNull().default(''),
    progress: integer('progress').notNull(),
    previousProgress: integer('previous_progress'),
    previousAt: timestamp('previous_at', { withTimezone: true }),
    source: text('source').notNull().default('user'),
    // The person it was for; null = nobody (a webhook, an automation).
    userId: uuid('user_id').references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index('project_updates_project_idx').on(t.projectId, t.createdAt)],
);

/**
 * One change to an issue, for its activity timeline (Linear's "changed status from Backlog to Todo").
 * Values are display snapshots taken at write time (a status's name, a project's name), so the
 * history still reads right after a status is renamed or a project deleted. Written only by
 * `services/history.ts`, see there for the shape of `from`/`to` per field.
 */
export const issueHistory = pgTable(
  'issue_history',
  {
    id: id(),
    issueId: uuid('issue_id')
      .notNull()
      .references(() => issues.id, { onDelete: 'cascade' }),
    // 'created', 'title', 'description', 'status', 'priority', 'dueDate', 'dueTime', 'project',
    // 'milestone', 'labels', 'deleted' (moved to the trash), 'restored', 'link' (a resource added
    // or removed: null → { url, title } or back), 'relation' (null → { kind, issueId, identifier,
    // title } or back, `kind` from this issue's side).
    field: text('field').notNull(),
    from: jsonb('from'),
    to: jsonb('to'),
    // Who: 'user', 'mcp', or a connector id — like `comments.source`.
    source: text('source').notNull().default('user'),
    // The person it was for; null = nobody (a webhook, an automation).
    userId: uuid('user_id').references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index('issue_history_issue_idx').on(t.issueId, t.createdAt)],
);

/**
 * Who follows an issue: its activity reaches their inbox (`services/inbox.ts`). Added when someone
 * creates it, is assigned to it or comments on it; `subscribed = false` is an explicit unsubscribe, which
 * none of those undo.
 */
export const issueSubscriptions = pgTable(
  'issue_subscriptions',
  {
    issueId: uuid('issue_id')
      .notNull()
      .references(() => issues.id, { onDelete: 'cascade' }),
    userId: personId(),
    subscribed: boolean('subscribed').notNull().default(true),
    // Only activity from here on is news to them; null = all of it (they were there from the start).
    since: timestamp('since', { withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.issueId, t.userId] })],
);

/**
 * A person's read/archive marks for their inbox (`services/inbox.ts`), one row per issue that has
 * had one. The inbox itself is derived from `issue_history` and `comments`; an issue with no row
 * here is unread and not archived.
 */
export const inboxState = pgTable(
  'inbox_state',
  {
    issueId: uuid('issue_id')
      .notNull()
      .references(() => issues.id, { onDelete: 'cascade' }),
    userId: personId(),
    // Activity after this is unread.
    readAt: timestamp('read_at', { withTimezone: true }),
    // Activity up to this is out of the inbox; new activity brings the issue back.
    archivedAt: timestamp('archived_at', { withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.issueId, t.userId] })],
);

/**
 * "Remind me" (`services/reminders.ts`): at `remind_at` the issue shows up in the person's inbox. They
 * have at most one pending reminder per issue (setting another replaces it); rows whose time has passed
 * are kept, because they are the inbox events.
 */
export const issueReminders = pgTable(
  'issue_reminders',
  {
    id: id(),
    issueId: uuid('issue_id')
      .notNull()
      .references(() => issues.id, { onDelete: 'cascade' }),
    userId: personId(),
    remindAt: timestamp('remind_at', { withTimezone: true }).notNull(),
    // Set through: 'user' or 'mcp'.
    source: text('source').notNull().default('user'),
    createdAt: createdAt(),
  },
  (t) => [index('issue_reminders_issue_idx').on(t.issueId, t.remindAt)],
);

/**
 * Links the owner attached to an issue (Linear's "Add link…", listed under Resources), unlike
 * `external_links`, which records where a connector's issue came from. `title` is the one typed in
 * the dialog, else the page's own; `description` and `iconUrl` are read from the page when added.
 */
export const issueResources = pgTable(
  'issue_resources',
  {
    id: id(),
    issueId: uuid('issue_id')
      .notNull()
      .references(() => issues.id, { onDelete: 'cascade' }),
    url: text('url').notNull(),
    title: text('title'),
    description: text('description'),
    iconUrl: text('icon_url'),
    // Who added it: 'user' or 'mcp'.
    source: text('source').notNull().default('user'),
    createdAt: createdAt(),
  },
  (t) => [unique().on(t.issueId, t.url)],
);

/** A triage rule's condition (services/triage-rules-match.ts). Values are any-of. */
export type TriageCondition =
  | { field: 'source'; anyOf: string[] }
  | { field: 'text'; in: 'title' | 'description' | 'either'; anyOf: string[] }
  | { field: 'labels'; op: 'any' | 'none'; anyOf: string[] }
  | { field: 'priority'; anyOf: number[] };

/** A triage rule's action. References are ids (renames don't break a rule); labels are names. */
export type TriageAction =
  | { type: 'route'; teamId: string }
  | { type: 'addLabels'; names: string[] }
  | { type: 'priority'; value: number }
  | { type: 'assignee'; assigneeId: string | null }
  | { type: 'project'; projectId: string | null }
  | { type: 'accept'; stateId?: string };

/** The last change a rule had to skip (an earlier rule won, a target is gone, a routing cycle). */
export type TriageRuleConflict = {
  issueId: string;
  identifier: string;
  message: string;
  at: string;
};

/**
 * Triage rules (Linear's): an ordered list per triage queue, run when an issue enters triage. The
 * workspace's rules hang off the intake team's row, which is kept while workspace triage is off.
 */
export const triageRules = pgTable(
  'triage_rules',
  {
    id: id(),
    teamId: uuid('team_id')
      .notNull()
      .references(() => teams.id, { onDelete: 'cascade' }),
    position: integer('position').notNull().default(0),
    name: text('name').notNull(),
    enabled: boolean('enabled').notNull().default(true),
    conditions: jsonb('conditions').$type<TriageCondition[]>().notNull().default([]),
    actions: jsonb('actions').$type<TriageAction[]>().notNull(),
    lastConflict: jsonb('last_conflict').$type<TriageRuleConflict>(),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('triage_rules_team_position_idx').on(t.teamId, t.position)],
);

export type SuggestedLabel = { name: string; reason: string };
export type SuggestedDuplicate = { issueId: string; reason: string };

/**
 * A language model's triage suggestions for one issue (services/triage-suggestions.ts), cached until
 * the issue's title, description or team changes (`input_hash`). Never applied without a click.
 */
export const triageSuggestions = pgTable('triage_suggestions', {
  issueId: uuid('issue_id')
    .primaryKey()
    .references(() => issues.id, { onDelete: 'cascade' }),
  inputHash: text('input_hash').notNull(),
  // 'ready' or 'failed' (the model errored or timed out; the web offers a retry).
  status: text('status').notNull(),
  teamId: uuid('team_id').references(() => teams.id, { onDelete: 'set null' }),
  teamReason: text('team_reason'),
  labels: jsonb('labels').$type<SuggestedLabel[]>().notNull().default([]),
  duplicates: jsonb('duplicates').$type<SuggestedDuplicate[]>().notNull().default([]),
  error: text('error'),
  model: text('model'),
  // Dismissed for this version of the issue; a new hash brings suggestions back.
  dismissedHash: text('dismissed_hash'),
  createdAt: createdAt(),
});

/**
 * Folders in the sidebar's Favorites (Linear's). One level: a folder holds favorites, not folders.
 * Top-level folders and top-level favorites share one `sort_order` sequence.
 */
export const favoriteFolders = pgTable('favorite_folders', {
  id: id(),
  workspaceId: workspaceId(),
  userId: personId(),
  name: text('name').notNull(),
  sortOrder: real('sort_order').notNull().default(0),
  createdAt: createdAt(),
});

/**
 * The sidebar's Favorites (Linear's): exactly one of the four targets is set. Each FK cascades, so
 * deleting the thing drops its favorite; a trashed issue's row is kept but not listed.
 */
export const favorites = pgTable(
  'favorites',
  {
    id: id(),
    workspaceId: workspaceId(),
    userId: personId(),
    // null = top level. `deleteFolder()` moves a folder's favorites out before deleting it; SET NULL
    // is only the backstop.
    folderId: uuid('folder_id').references(() => favoriteFolders.id, { onDelete: 'set null' }),
    issueId: uuid('issue_id').references(() => issues.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'cascade' }),
    initiativeId: uuid('initiative_id').references(() => initiatives.id, { onDelete: 'cascade' }),
    teamId: uuid('team_id').references(() => teams.id, { onDelete: 'cascade' }),
    // Display order within its folder (or the top level); a new favorite goes last.
    sortOrder: real('sort_order').notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    unique().on(t.userId, t.issueId),
    unique().on(t.userId, t.projectId),
    unique().on(t.userId, t.initiativeId),
    unique().on(t.userId, t.teamId),
    check(
      'favorites_one_target',
      sql`num_nonnulls(${t.issueId}, ${t.projectId}, ${t.initiativeId}, ${t.teamId}) = 1`,
    ),
  ],
);

// Ties an issue to the thing it came from (an email thread, a news item, a workout).
// (source, external_id) is the dedupe key in a workspace, so re-running a connector never duplicates.
export const externalLinks = pgTable(
  'external_links',
  {
    id: id(),
    workspaceId: workspaceId(),
    issueId: uuid('issue_id')
      .notNull()
      .references(() => issues.id, { onDelete: 'cascade' }),
    source: text('source').notNull(),
    externalId: text('external_id').notNull(),
    url: text('url'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    createdAt: createdAt(),
  },
  (t) => [
    unique().on(t.workspaceId, t.source, t.externalId),
    index('external_links_issue_idx').on(t.issueId),
  ],
);

// Per-connector config + sync cursor.
export const connectorState = pgTable(
  'connector_state',
  {
    workspaceId: workspaceId(),
    connectorId: text('connector_id').notNull(),
    enabled: boolean('enabled').notNull().default(true),
    config: jsonb('config').$type<Record<string, unknown>>().notNull().default({}),
    cursor: text('cursor'),
    lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.connectorId] })],
);

/**
 * OAuth 2.1 for remote MCP clients (the claude.ai / Claude app "custom connector"), see
 * `services/oauth.ts`. Clients register themselves (RFC 7591) and are public: PKCE secures the
 * code exchange, not a client secret. Codes and tokens are stored only as SHA-256 hashes, so a
 * leaked database row can't be replayed. Deleting a client (Settings → Disconnect) cascades.
 */
export const oauthClients = pgTable('oauth_clients', {
  clientId: text('client_id').primaryKey(),
  clientName: text('client_name').notNull(),
  redirectUris: text('redirect_uris').array().notNull(),
  createdAt: createdAt(),
});

export const oauthCodes = pgTable('oauth_codes', {
  codeHash: text('code_hash').primaryKey(),
  workspaceId: workspaceId(),
  userId: personId(),
  clientId: text('client_id')
    .notNull()
    .references(() => oauthClients.clientId, { onDelete: 'cascade' }),
  redirectUri: text('redirect_uri').notNull(),
  codeChallenge: text('code_challenge').notNull(),
  scope: text('scope').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  // Set on exchange rather than deleting the row, so a replayed code is told apart from an unknown one.
  consumedAt: timestamp('consumed_at', { withTimezone: true }),
  createdAt: createdAt(),
});

/** One row per access/refresh pair; a refresh revokes its row and issues a new one. */
export const oauthTokens = pgTable(
  'oauth_tokens',
  {
    id: id(),
    // The one workspace the connection reads and writes.
    workspaceId: workspaceId(),
    userId: personId(),
    accessHash: text('access_hash').notNull().unique(),
    refreshHash: text('refresh_hash').notNull().unique(),
    clientId: text('client_id')
      .notNull()
      .references(() => oauthClients.clientId, { onDelete: 'cascade' }),
    scope: text('scope').notNull(),
    accessExpiresAt: timestamp('access_expires_at', { withTimezone: true }).notNull(),
    refreshExpiresAt: timestamp('refresh_expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index('oauth_tokens_client_idx').on(t.clientId)],
);

/**
 * The in-app agent chat (services/agent-chats.ts). A chat's messages are AI SDK UIMessages, stored
 * as they stream (`parts` = text and tool steps), so a reopened chat renders and continues as-is.
 * History only: deleting a chat never touches what the agent did in it.
 */
export const agentChats = pgTable('agent_chats', {
  id: id(),
  workspaceId: workspaceId(),
  userId: personId(),
  // From the first message until they rename it (`titleCustom`).
  title: text('title').notNull(),
  titleCustom: boolean('title_custom').notNull().default(false),
  createdAt: createdAt(),
  // Bumped on every message: the history lists by it.
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const agentMessages = pgTable(
  'agent_messages',
  {
    // The UIMessage id (made by the AI SDK, client or server side), unique per chat.
    id: text('id').notNull(),
    chatId: uuid('chat_id')
      .notNull()
      .references(() => agentChats.id, { onDelete: 'cascade' }),
    role: text('role').notNull(), // 'user' | 'assistant'
    parts: jsonb('parts').notNull(),
    // A user message: its page context ({ kind, id, label }). A reply: model id, usage, stop state.
    metadata: jsonb('metadata'),
    seq: integer('seq').generatedAlwaysAsIdentity(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.chatId, t.id] }),
    index('agent_messages_chat_seq_idx').on(t.chatId, t.seq),
  ],
);

export const teamsRelations = relations(teams, ({ many }) => ({
  states: many(workflowStates),
  issues: many(issues),
}));

export const workflowStatesRelations = relations(workflowStates, ({ one }) => ({
  team: one(teams, { fields: [workflowStates.teamId], references: [teams.id] }),
}));

export const projectsRelations = relations(projects, ({ many }) => ({
  issues: many(issues),
  milestones: many(projectMilestones),
  comments: many(projectComments),
  updates: many(projectUpdates),
  initiatives: many(initiativeProjects),
}));

export const initiativesRelations = relations(initiatives, ({ one, many }) => ({
  team: one(teams, { fields: [initiatives.teamId], references: [teams.id] }),
  projects: many(initiativeProjects),
  labels: many(initiativeLabelLinks),
}));

export const initiativeProjectsRelations = relations(initiativeProjects, ({ one }) => ({
  initiative: one(initiatives, {
    fields: [initiativeProjects.initiativeId],
    references: [initiatives.id],
  }),
  project: one(projects, { fields: [initiativeProjects.projectId], references: [projects.id] }),
}));

export const initiativeLabelsRelations = relations(initiativeLabels, ({ many }) => ({
  initiatives: many(initiativeLabelLinks),
}));

export const initiativeLabelLinksRelations = relations(initiativeLabelLinks, ({ one }) => ({
  initiative: one(initiatives, {
    fields: [initiativeLabelLinks.initiativeId],
    references: [initiatives.id],
  }),
  label: one(initiativeLabels, {
    fields: [initiativeLabelLinks.labelId],
    references: [initiativeLabels.id],
  }),
}));

export const projectCommentsRelations = relations(projectComments, ({ one }) => ({
  project: one(projects, { fields: [projectComments.projectId], references: [projects.id] }),
}));

export const projectUpdatesRelations = relations(projectUpdates, ({ one }) => ({
  project: one(projects, { fields: [projectUpdates.projectId], references: [projects.id] }),
}));

export const projectMilestonesRelations = relations(projectMilestones, ({ one, many }) => ({
  project: one(projects, { fields: [projectMilestones.projectId], references: [projects.id] }),
  issues: many(issues),
}));

export const issuesRelations = relations(issues, ({ one, many }) => ({
  team: one(teams, { fields: [issues.teamId], references: [teams.id] }),
  state: one(workflowStates, { fields: [issues.stateId], references: [workflowStates.id] }),
  assignee: one(assignees, { fields: [issues.assigneeId], references: [assignees.id] }),
  project: one(projects, { fields: [issues.projectId], references: [projects.id] }),
  milestone: one(projectMilestones, {
    fields: [issues.milestoneId],
    references: [projectMilestones.id],
  }),
  cycle: one(cycles, { fields: [issues.cycleId], references: [cycles.id] }),
  parent: one(issues, {
    fields: [issues.parentId],
    references: [issues.id],
    relationName: 'parent',
  }),
  children: many(issues, { relationName: 'parent' }),
  labels: many(issueLabels),
  comments: many(comments),
  history: many(issueHistory),
  links: many(externalLinks),
  resources: many(issueResources),
}));

export const issueLabelsRelations = relations(issueLabels, ({ one }) => ({
  issue: one(issues, { fields: [issueLabels.issueId], references: [issues.id] }),
  label: one(labels, { fields: [issueLabels.labelId], references: [labels.id] }),
}));

export const recurringIssuesRelations = relations(recurringIssues, ({ one, many }) => ({
  team: one(teams, { fields: [recurringIssues.teamId], references: [teams.id] }),
  assignee: one(assignees, { fields: [recurringIssues.assigneeId], references: [assignees.id] }),
  project: one(projects, { fields: [recurringIssues.projectId], references: [projects.id] }),
  milestone: one(projectMilestones, {
    fields: [recurringIssues.milestoneId],
    references: [projectMilestones.id],
  }),
  labels: many(recurringIssueLabels),
}));

export const recurringIssueLabelsRelations = relations(recurringIssueLabels, ({ one }) => ({
  recurringIssue: one(recurringIssues, {
    fields: [recurringIssueLabels.recurringIssueId],
    references: [recurringIssues.id],
  }),
  label: one(labels, { fields: [recurringIssueLabels.labelId], references: [labels.id] }),
}));

export const commentsRelations = relations(comments, ({ one }) => ({
  issue: one(issues, { fields: [comments.issueId], references: [issues.id] }),
}));

export const issueHistoryRelations = relations(issueHistory, ({ one }) => ({
  issue: one(issues, { fields: [issueHistory.issueId], references: [issues.id] }),
}));

export const issueResourcesRelations = relations(issueResources, ({ one }) => ({
  issue: one(issues, { fields: [issueResources.issueId], references: [issues.id] }),
}));

export const externalLinksRelations = relations(externalLinks, ({ one }) => ({
  issue: one(issues, { fields: [externalLinks.issueId], references: [issues.id] }),
}));

/** How a person arranged their sidebar (`services/sidebar.ts`); no row = the default. */
export const sidebarPreferences = pgTable(
  'sidebar_preferences',
  {
    workspaceId: workspaceId(),
    userId: personId(),
    // In order. Read through `mergeSidebar`: the list of pages changes over time.
    items: jsonb('items').$type<SidebarEntry[]>().notNull(),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.userId] })],
);

/** The Checklist page's items: plain checkboxes, deliberately not issues. */
export const checklistItems = pgTable('checklist_items', {
  id: id(),
  workspaceId: workspaceId(),
  userId: personId(),
  text: text('text').notNull(),
  done: boolean('done').notNull().default(false),
  createdAt: createdAt(),
});
