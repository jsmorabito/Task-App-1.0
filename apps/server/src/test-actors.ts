import type { Actor } from './services/actor';

/** For tests that don't care who did it: a change through `source`, by nobody in particular. */
export const via = (source: string, userId: string | null = null): Actor => ({ source, userId });
export const USER = via('user');
