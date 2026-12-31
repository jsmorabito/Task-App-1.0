import { and, eq, inArray, type SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import { db, schema } from '../db';
import type { PersonScope, Scope } from './scope';

const { projects, teams } = schema;

// The filters that keep workspaces apart. Every query on workspace data carries one of these, or works
// on an id that a scoped lookup returned (`resolveIssueId`, `resolveTeam`, `assertLiveProject`, …) —
// never on an id straight from a client. isolation.db.test.ts calls every procedure and tool with
// another workspace's ids.

/** For a table with its own `workspace_id`. */
export const inWorkspace = (table: { workspaceId: PgColumn }, { workspaceId }: Scope): SQL =>
  eq(table.workspaceId, workspaceId);

/** For a table of personal things: this person's rows, in this workspace. */
export const ofPerson = (
  table: { workspaceId: PgColumn; userId: PgColumn },
  { workspaceId, userId }: PersonScope,
): SQL => and(eq(table.workspaceId, workspaceId), eq(table.userId, userId))!;

/** For rows that belong to a team (statuses, labels, rules, recurring issues): pass their `teamId`. */
export const ofWorkspaceTeam = (teamId: PgColumn, scope: Scope): SQL =>
  inArray(teamId, db.select({ id: teams.id }).from(teams).where(inWorkspace(teams, scope)));

/** For rows that belong to a project (milestones, comments, updates): pass their `projectId`. */
export const ofWorkspaceProject = (projectId: PgColumn, scope: Scope): SQL =>
  inArray(
    projectId,
    db.select({ id: projects.id }).from(projects).where(inWorkspace(projects, scope)),
  );
