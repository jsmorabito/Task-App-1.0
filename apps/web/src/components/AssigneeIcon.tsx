import { Bot, CircleUserRound, UserRound } from 'lucide-react';

export type AssigneeKind = 'owner' | 'agent';

/** The assignee's glyph: you, an agent, or an empty (dashed) person for no assignee. Shapes differ,
 * not colors, so it reads in the monochrome Console theme too. */
export function AssigneeIcon({ kind, size = 14 }: { kind: AssigneeKind | null; size?: number }) {
  if (kind === 'agent') return <Bot size={size} />;
  if (kind === 'owner') return <CircleUserRound size={size} />;
  return <UserRound size={size} className="text-muted-foreground" strokeDasharray="2 2" />;
}
