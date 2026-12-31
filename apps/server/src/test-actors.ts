import type { Actor } from './services/actor';
import { FIRST_WORKSPACE } from './services/scope';

/** For tests that don't care who did it: a change through `source`, by nobody in particular. */
export const via = (source: string, userId: string | null = null): Actor => ({
  ...FIRST_WORKSPACE,
  source,
  userId,
});
export const USER = via('user');

/** The server owner in the first workspace, for what belongs to a person. Call after the migrations. */
export async function owner(source = 'user') {
  const { ownerActor } = await import('./services/actor');
  return ownerActor(source, FIRST_WORKSPACE);
}
