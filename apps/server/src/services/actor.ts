import { ForbiddenError } from './errors';
import type { PersonScope, Scope } from './scope';
import { personIn, serverOwner } from './users';

/**
 * Who makes a change, for the activity: in which workspace, through what (`user` = the web app, `mcp`,
 * `agent-chat`, a connector id, `triage-rule`, `recurring`) and for which person — null when it's
 * nobody's doing (a webhook, an automation). Required everywhere, never defaulted: a forgotten one would
 * put someone else's name on a change, or the change in someone else's workspace.
 */
export type Actor = Scope & { source: string; userId: string | null };

/** An actor who is somebody: what the web app and the tools act as, so they also reach personal things. */
export type PersonActor = Actor & PersonScope;

/** The columns that record who made a change. */
export const credit = ({ source, userId }: Actor) => ({ source, userId });

/**
 * Something acting for the server owner, as a person in that workspace: the API token, the local MCP
 * server, Obsidian. Refused where they have no access: running the server is no way into a workspace.
 */
export async function ownerActor(source: string, { workspaceId }: Scope): Promise<PersonActor> {
  const person = await personIn((await serverOwner()).id, { workspaceId });
  if (!person) throw new ForbiddenError('The server owner has no access to this workspace');
  return { workspaceId, source, userId: person.id };
}
