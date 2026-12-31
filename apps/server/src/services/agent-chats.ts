// Chat history for the in-app agent (services/agent.ts streams; this stores). Messages are AI SDK
// UIMessages kept as-is, so the web can render a reopened chat and the agent can continue it.
import { and, asc, desc, eq, gt, sql } from 'drizzle-orm';
import { db, schema } from '../db';
import { BadRequestError, NotFoundError } from './errors';
import type { Scope } from './scope';
import { inWorkspace } from './scoped';

const { agentChats, agentMessages } = schema;

export type StoredMessage = {
  id: string;
  role: 'user' | 'assistant';
  parts: unknown[];
  metadata?: unknown;
};

const TITLE_MAX = 80;

const chatIn = (id: string, scope: Scope) =>
  and(eq(agentChats.id, id), inWorkspace(agentChats, scope));

/** A chat's default title: the first line of its first message, shortened. */
export function titleFrom(text: string): string {
  const line = text.trim().split('\n')[0]!.trim().replace(/\s+/g, ' ');
  if (!line) return 'New chat';
  return line.length > TITLE_MAX ? `${line.slice(0, TITLE_MAX - 1).trimEnd()}…` : line;
}

/** `id` is chosen by the web (useChat's chat id), so a new chat needs no round trip first. */
export async function createChat(firstText: string, scope: Scope, id?: string) {
  const [chat] = await db
    .insert(agentChats)
    .values({ ...(id ? { id } : {}), workspaceId: scope.workspaceId, title: titleFrom(firstText) })
    .onConflictDoNothing()
    .returning();
  if (chat) return chat;
  const [existing] = await db.select().from(agentChats).where(chatIn(id!, scope));
  if (!existing) throw new NotFoundError('Chat not found');
  return existing;
}

/** Newest activity first. */
export async function listChats(scope: Scope) {
  return db
    .select({ id: agentChats.id, title: agentChats.title, updatedAt: agentChats.updatedAt })
    .from(agentChats)
    .where(inWorkspace(agentChats, scope))
    .orderBy(desc(agentChats.updatedAt))
    .limit(200);
}

export async function getChat(id: string, scope: Scope) {
  const [chat] = await db.select().from(agentChats).where(chatIn(id, scope));
  if (!chat) throw new NotFoundError('Chat not found');
  const rows = await db
    .select()
    .from(agentMessages)
    .where(eq(agentMessages.chatId, id))
    .orderBy(asc(agentMessages.seq));
  const messages: StoredMessage[] = rows.map((r) => ({
    id: r.id,
    role: r.role as StoredMessage['role'],
    parts: r.parts as unknown[],
    ...(r.metadata == null ? {} : { metadata: r.metadata }),
  }));
  return { ...chat, messages };
}

/** Insert a message, or replace it (same id: a reply saved again as it grows). Bumps the chat. */
export async function saveMessage(chatId: string, message: StoredMessage, scope: Scope) {
  await db.transaction(async (tx) => {
    const [chat] = await tx
      .update(agentChats)
      .set({ updatedAt: sql`now()` })
      .where(chatIn(chatId, scope))
      .returning({ id: agentChats.id });
    if (!chat) throw new NotFoundError('Chat not found');
    const values = {
      role: message.role,
      parts: message.parts,
      metadata: message.metadata ?? null,
    };
    await tx
      .insert(agentMessages)
      .values({ chatId, id: message.id, ...values })
      .onConflictDoUpdate({ target: [agentMessages.chatId, agentMessages.id], set: values });
  });
}

/**
 * Deletes the messages stored after `messageId`: a resent message (the panel's Retry, useChat's
 * regenerate) replaces everything after it, as it does on screen.
 */
export async function deleteMessagesAfter(chatId: string, messageId: string, scope: Scope) {
  const [from] = await db
    .select({ seq: agentMessages.seq })
    .from(agentMessages)
    .innerJoin(agentChats, eq(agentChats.id, agentMessages.chatId))
    .where(and(chatIn(chatId, scope), eq(agentMessages.id, messageId)));
  if (!from) return;
  await db
    .delete(agentMessages)
    .where(and(eq(agentMessages.chatId, chatId), gt(agentMessages.seq, from.seq)));
}

export async function renameChat(id: string, title: string, scope: Scope) {
  const clean = title.trim().replace(/\s+/g, ' ');
  if (!clean) throw new BadRequestError('A chat needs a title');
  const [chat] = await db
    .update(agentChats)
    .set({ title: clean.slice(0, 200), titleCustom: true })
    .where(chatIn(id, scope))
    .returning();
  if (!chat) throw new NotFoundError('Chat not found');
  return chat;
}

/** Deletes the chat and its messages — never anything the agent did in it. */
export async function deleteChat(id: string, scope: Scope) {
  await db.delete(agentChats).where(chatIn(id, scope));
}
