/** Who is behind an entry: through what, and for which person (null: a webhook, an automation). */
export type ActorInfo = { source: string; by: { id: string; name: string } | null };

const THROUGH: Record<string, string> = {
  mcp: 'Claude',
  'agent-chat': 'Agent',
  'triage-rule': 'Triage rule',
};

/** "You", "Sam", "Claude (Sam)", or a connector's or automation's name alone. */
export function actorName({ source, by }: ActorInfo, viewerId: string | undefined): string {
  const mine = !!by && by.id === viewerId;
  // Nobody recorded: never claim it was the viewer.
  if (source === 'user') return mine ? 'You' : (by?.name ?? 'Someone');
  const through = THROUGH[source] ?? source.charAt(0).toUpperCase() + source.slice(1);
  return by ? `${through} (${mine ? 'you' : by.name})` : through;
}
