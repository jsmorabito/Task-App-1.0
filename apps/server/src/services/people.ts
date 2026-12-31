import { and, eq, inArray } from 'drizzle-orm';
import { schema, type Executor } from '../db';
import type { Scope } from './scope';
import { inWorkspace } from './scoped';

const { assignees, users } = schema;

/** The person behind a change or a comment, by their current name (deactivated people too). */
export type Person = { id: string; name: string };

/** Activity rows with `userId` replaced by `by`: who it was, or null when it was nobody's doing. */
export async function withPeople<T extends { userId: string | null }>(
  ex: Executor,
  rows: T[],
  scope: Scope,
) {
  const ids = [...new Set(rows.flatMap((r) => r.userId ?? []))];
  const people = ids.length
    ? await ex
        .select({ id: users.id, name: assignees.name })
        .from(users)
        .innerJoin(assignees, eq(assignees.userId, users.id))
        .where(and(inArray(users.id, ids), inWorkspace(assignees, scope)))
    : [];
  const byId = new Map<string, Person>(people.map((p) => [p.id, p]));
  return rows.map(({ userId, ...row }) => ({ ...row, by: (userId && byId.get(userId)) || null }));
}
