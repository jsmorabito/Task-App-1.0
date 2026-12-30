import { useQuery } from '@tanstack/react-query';
import { Bot, CircleUserRound, UserRound } from 'lucide-react';
import { useTRPC } from '../lib/trpc';

/** From Anthropic's press kit, unaltered. */
const CLAUDE_ICON = '/agents/claude.svg';

export type AssigneeKind = 'person' | 'agent';

/**
 * The assignee's glyph: a person, an agent (its picture if it has one, else a bot), or an empty (dashed)
 * person for no assignee. Shapes differ, not colors, so it reads in the monochrome Console theme.
 * Pictures aren't in issue payloads (they can be KBs); they come from the cached assignee list, which
 * every row shares, so pass `id` for an agent.
 */
export function AssigneeIcon({
  kind,
  id,
  size = 14,
}: {
  kind: AssigneeKind | null;
  id?: string;
  size?: number;
}) {
  const image = useAssigneeImage(kind === 'agent' ? id : undefined);
  if (image) {
    return (
      <img
        src={image}
        alt=""
        width={size}
        height={size}
        className="shrink-0 rounded-full object-cover"
        style={{ width: size, height: size }}
      />
    );
  }
  if (kind === 'agent') return <Bot size={size} />;
  if (kind === 'person') return <CircleUserRound size={size} />;
  return <UserRound size={size} className="text-muted-foreground" strokeDasharray="2 2" />;
}

function useAssigneeImage(id: string | undefined) {
  const trpc = useTRPC();
  const { data } = useQuery({
    ...trpc.assignee.list.queryOptions(undefined, { staleTime: 60_000 }),
    enabled: !!id,
    select: (list) => {
      const agent = list.find((a) => a.id === id);
      // An agent called Claude with no picture of its own gets Anthropic's icon (public/agents/).
      return agent?.image ?? (agent?.name.toLowerCase() === 'claude' ? CLAUDE_ICON : null);
    },
  });
  return data ?? null;
}
