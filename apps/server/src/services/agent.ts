// The in-app agent chat: one turn = load the chat, run the model with the tool table in a loop,
// stream the reply as an AI SDK UI message stream, and store it. The web side is AgentPanel
// (useChat); the route is routes/agent.ts. Prompt text lives in agent-prompt.ts.
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  readUIMessageStream,
  isStepCount,
  streamText,
  tool,
  type LanguageModel,
  type SystemModelMessage,
  type ToolSet,
  type UIMessage,
  type UIMessageChunk,
} from 'ai';
import { z } from 'zod';
import { env } from '../env';
import { agentConfig, agentModel } from '../lib/agent-model';
import { claudeLogin } from '../lib/claude-login';
import { todayISO } from '../lib/dates';
import { TOOLS } from '../tools';
import {
  createChat,
  deleteMessagesAfter,
  getChat,
  saveMessage,
  type StoredMessage,
} from './agent-chats';
import { BadRequestError, ForbiddenError, NotFoundError } from './errors';
import { getInitiative } from './initiatives';
import { getIssue } from './issues';
import { getProject } from './projects';
import {
  fitResult,
  stableInstructions,
  turnInstructions,
  type PageContextKind,
} from './agent-prompt';
import type { PersonScope } from './scope';
import { listTeams } from './teams';
import type { SessionUser } from './users';

export const AGENT_SOURCE = 'agent-chat';
/** What everyone but the server owner sees instead of the model's own error. */
export const MODEL_FAILED =
  "The model couldn't answer. Try again, or tell whoever runs the server.";
/** Most model steps (each may call tools) in one turn. */
export const MAX_STEPS = 20;

export const pageContextInput = z.object({
  kind: z.enum(['issue', 'project', 'initiative']),
  id: z.string().min(1).max(200),
  label: z.string().max(300).optional(),
});
export type PageContext = z.infer<typeof pageContextInput>;

export const agentChatInput = z.object({
  chatId: z.uuid(),
  message: z.object({
    id: z.string().min(1).max(200),
    role: z.literal('user'),
    parts: z.array(z.looseObject({ type: z.string() })).min(1),
    metadata: z.unknown().optional(),
  }),
  context: pageContextInput.nullish(),
});

/** Claude Code runs on the server owner's personal Claude plan, so nobody else may use it. */
const OWNERS_PLAN =
  "The agent runs on the server owner's own Claude plan, so it's only available to them.";

export async function agentStatus(user: Pick<SessionUser, 'isServerOwner'>) {
  const config = agentConfig(env);
  if (!config.configured) {
    return { configured: false as const, provider: config.provider, missing: config.missing };
  }
  if (config.provider === 'claude-code' && !user.isServerOwner) {
    return {
      configured: false as const,
      provider: config.provider,
      missing: [],
      hint: OWNERS_PLAN,
    };
  }
  if (config.provider === 'claude-code') {
    // Configured, but it runs on Claude Code's own sign-in: say so now rather than on the first message.
    const login = await claudeLogin();
    if (login && !login.loggedIn) {
      return {
        configured: false as const,
        provider: config.provider,
        missing: [],
        hint: login.expiresAt
          ? 'The Claude sign-in has expired. Run `claude login` on the machine running Task App, then reopen this panel.'
          : 'Claude Code is not signed in. Run `claude login` on the machine running Task App (or set CLAUDE_CODE_OAUTH_TOKEN from `claude setup-token`), then reopen this panel.',
      };
    }
  }
  return { configured: true as const, provider: config.provider, model: config.model };
}

/** The tool table as AI SDK tools, writing as the agent for `who`. */
function agentTools(who: PersonScope): ToolSet {
  return Object.fromEntries(
    TOOLS.map((t) => [
      t.name,
      tool({
        description: t.description,
        inputSchema: z.object(t.input ?? {}),
        execute: async (args: Record<string, unknown>) =>
          fitResult(await t.run(args, { ...who, source: AGENT_SOURCE })),
      }),
    ]),
  );
}

/** The record the person is looking at, read now (never trusted from the client). */
async function loadPage(context: PageContext | null | undefined, scope: PersonScope) {
  if (!context) return null;
  const load: Record<PageContextKind, (id: string) => Promise<unknown>> = {
    issue: (id) => getIssue(id, scope),
    project: (id) => getProject(id, scope),
    initiative: (id) => getInitiative(id, scope),
  };
  try {
    return { kind: context.kind, record: await load[context.kind](context.id) };
  } catch (error) {
    // Gone or trashed since the page loaded: answer without it rather than failing the turn.
    if (error instanceof NotFoundError) return null;
    throw error;
  }
}

const textOf = (parts: { type: string; text?: unknown }[]) =>
  parts
    .filter((p) => p.type === 'text' && typeof p.text === 'string')
    .map((p) => p.text as string)
    .join('\n');

/** Run one turn of a chat and return the streaming response. Creates the chat on its first message. */
export async function runAgentTurn(
  input: z.infer<typeof agentChatInput>,
  user: SessionUser,
  signal: AbortSignal,
  /** Tests pass a mock model; otherwise it comes from the environment. */
  deps: { model?: LanguageModel; provider?: typeof env.AGENT_PROVIDER } = {},
): Promise<Response> {
  const config = agentConfig(env);
  if ((deps.provider ?? config.provider) === 'claude-code' && !user.isServerOwner) {
    throw new ForbiddenError(OWNERS_PLAN);
  }
  if (!config.configured && !deps.model) {
    throw new BadRequestError(`The agent is not configured: set ${config.missing.join(', ')}.`);
  }
  const userMessage: StoredMessage = {
    id: input.message.id,
    role: 'user',
    parts: input.message.parts,
    metadata: input.context ? { context: input.context } : undefined,
  };
  const scope: PersonScope = { workspaceId: user.workspaceId, userId: user.id };
  const existing = await getChat(input.chatId, scope).catch((error) => {
    if (error instanceof NotFoundError) return null;
    throw error;
  });
  if (!existing) await createChat(textOf(input.message.parts), scope, input.chatId);
  // The same message again is a retry: what followed it (a failed or partial reply) is replaced.
  else if (existing.messages.some((m) => m.id === input.message.id)) {
    await deleteMessagesAfter(input.chatId, input.message.id, scope);
  }
  await saveMessage(input.chatId, userMessage, scope);

  const [{ messages }, teams, page] = await Promise.all([
    getChat(input.chatId, scope),
    listTeams(scope),
    loadPage(input.context, scope),
  ]);
  const history = messages as UIMessage[];
  const tools = agentTools(scope);

  const anthropic = config.provider === 'anthropic';
  const claudeCode = config.provider === 'claude-code' && !deps.model;
  // The model actually used: an injected one (tests) wins over the environment's.
  const modelId =
    deps.model && typeof deps.model !== 'string'
      ? deps.model.modelId
      : config.configured
        ? config.model
        : 'unknown';
  const instructions: SystemModelMessage[] = [
    {
      role: 'system',
      content: stableInstructions(),
      // Tools + these rules are the same every turn: one cache breakpoint covers both.
      ...(anthropic
        ? { providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' } } } }
        : {}),
    },
    {
      role: 'system',
      content: turnInstructions({ today: todayISO(), ownerName: user.name, teams, page }),
    },
  ];

  const model =
    deps.model ??
    agentModel(env, config as typeof config & { configured: true }, {
      tools,
      system: instructions.map((m) => m.content).join('\n\n'),
      maxTurns: MAX_STEPS,
    });
  const result = streamText({
    model,
    // Claude Code takes the instructions as its system prompt and runs the tools itself (over MCP,
    // see agentModel); passing them here too would only add them to the prompt and warn.
    ...(claudeCode ? {} : { instructions, tools, stopWhen: isStepCount(MAX_STEPS) }),
    messages: await convertToModelMessages(history, { tools, ignoreIncompleteToolCalls: true }),
    abortSignal: signal,
  });

  const stream = result.toUIMessageStream({
    originalMessages: history,
    messageMetadata: ({ part }) =>
      part.type === 'start'
        ? { model: modelId }
        : part.type === 'finish'
          ? { model: modelId, usage: part.totalUsage }
          : undefined,
    // The real error may name the server's setup, so it is for the server owner. Not for a workspace's
    // admins: anyone with an account can create a workspace and be one.
    onError: (error) => {
      const message = error instanceof Error ? error.message : String(error);
      if (user.isServerOwner) return message;
      console.error('agent: the model failed', message);
      return MODEL_FAILED;
    },
  });
  // One copy streams to the browser; the other is read here and stored. The SDK's own onEnd never
  // runs when the browser cancels (Stop, closing the tab), and the partial reply must still be kept.
  const [toClient, toStore] = stream.tee();
  void storeReply(input.chatId, toStore, signal, scope);
  return createUIMessageStreamResponse({ stream: toClient });
}

async function storeReply(
  chatId: string,
  stream: ReadableStream<UIMessageChunk>,
  signal: AbortSignal,
  scope: PersonScope,
) {
  let reply: UIMessage | undefined;
  try {
    for await (const message of readUIMessageStream({ stream })) reply = message;
  } catch (error) {
    console.error('agent: reading the reply failed', error);
  }
  if (!reply || reply.role !== 'assistant' || reply.parts.length === 0) return;
  const metadata = {
    ...((reply.metadata as object | undefined) ?? {}),
    ...(signal.aborted ? { stopped: true } : {}),
  };
  try {
    await saveMessage(
      chatId,
      { id: reply.id, role: 'assistant', parts: reply.parts, metadata },
      scope,
    );
  } catch (error) {
    console.error('agent: saving the reply failed', error);
  }
}
