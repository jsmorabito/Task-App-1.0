import { env } from '../../env';
import { serverOwnerProcedure, router } from '../trpc';

/**
 * What Settings → Obsidian shows so the plugin can be connected without a trip to the host's dashboard. The token
 * is the same API_TOKEN that guards /mcp and /webhooks. It acts for the owner, so only the owner can read it:
 * anyone else holding it could read the owner's private data and undo their own access limits.
 */
export const apiAccessRouter = router({
  get: serverOwnerProcedure.query(() => ({ token: env.API_TOKEN ?? null })),
});
