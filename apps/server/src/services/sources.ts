/**
 * Sources that are the owner acting: the app itself, Obsidian (the owner editing the note, which
 * would otherwise flood the inbox on every autosave), a recurring template (the owner's own
 * scheduled automation), and the in-app agent chat (the owner asked for those changes while
 * watching). Everything else — Claude over MCP, webhooks, other connectors — comes from outside:
 * its activity is inbox news, and the issues it creates start in triage (services/triage.ts).
 */
export const OWN_SOURCES: readonly string[] = ['user', 'obsidian', 'recurring', 'agent-chat'];

export const isOwnSource = (source: string) => OWN_SOURCES.includes(source);
