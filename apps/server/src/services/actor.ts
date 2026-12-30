import { ownerUser } from './users';

/**
 * Who makes a change, for the activity: through what (`user` = the web app, `mcp`, `agent-chat`, a
 * connector id, `triage-rule`, `recurring`) and for which person — null when it's nobody's doing (a
 * webhook, an automation). Required everywhere, never defaulted: a forgotten one would put someone
 * else's name on a change.
 */
export type Actor = { source: string; userId: string | null };

/** Something acting for the owner: the API token, the local MCP server, Obsidian. */
export const ownerActor = async (source: string): Promise<Actor> => ({
  source,
  userId: (await ownerUser()).id,
});
