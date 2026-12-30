import { useQuery } from '@tanstack/react-query';
import { Bot, CircleUserRound, UserRound } from 'lucide-react';
import { useTRPC } from '../lib/trpc';

/** From Anthropic's press kit, unaltered. */
const CLAUDE_ICON = '/agents/claude.svg';

export type AssigneeKind = 'person' | 'agent';

/**
 * The assignee's glyph: their picture if they have one, else a person or a bot, or an empty (dashed)
 * person for no assignee. Shapes differ, not colors, so it reads in the monochrome Console theme.
 * Pictures aren't in issue payloads (they can be KBs); they come from the cached assignee list, which
 * every row shares, so pass `id`.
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
  const image = useAssigneeImage(kind ? id : undefined);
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
      const found = list.find((a) => a.id === id);
      // An agent called Claude with no picture of its own gets Anthropic's icon (public/agents/).
      return (
        found?.image ??
        (found?.kind === 'agent' && found.name.toLowerCase() === 'claude' ? CLAUDE_ICON : null)
      );
    },
  });
  return data ?? null;
}
