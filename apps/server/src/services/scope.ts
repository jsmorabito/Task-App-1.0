/**
 * Which workspace something happens in. Every service that touches workspace data takes a `Scope` (a
 * read) or an `Actor` (a write, services/actor.ts), never defaulted, so a forgotten one is a type
 * error. The few jobs that cover every workspace say so in their name (`…Everywhere`).
 */
export type Scope = { workspaceId: string };

/** A read that depends on who asks ("me", the list of people). An `Actor` is one too. */
export type Viewer = Scope & { userId: string | null };

/**
 * One person in a workspace: what the personal services (inbox, reminders, favorites, checklist, chats,
 * connected apps, calendar) take. Everything they read and write is that person's alone.
 */
export type PersonScope = Scope & { userId: string };

/**
 * The workspace that existed before there could be several, with a fixed id. What a request, webhook,
 * token or sync that names no workspace means.
 */
export const FIRST_WORKSPACE: Scope = { workspaceId: '00000000-0000-4000-8000-000000000001' };
