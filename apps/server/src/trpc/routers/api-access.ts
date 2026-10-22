import { env } from '../../env';
import { procedure, router } from '../trpc';

/**
 * What Settings → Obsidian shows so the plugin can be connected without a trip to the host's dashboard. The token
 * is the same API_TOKEN that guards /mcp and /webhooks; like the calendar feed's secret URL, only a signed-in
 * owner (or someone who already holds the token) can read it.
 */
export const apiAccessRouter = router({
  get: procedure.query(() => ({ token: env.API_TOKEN ?? null })),
});
