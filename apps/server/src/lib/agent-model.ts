// Which model the in-app agent chat talks to. Pure config resolution (agentConfig) is separate from
// building the provider, so it can be tested without network or keys.
import { createAnthropic } from '@ai-sdk/anthropic';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { LanguageModel, ToolSet } from 'ai';
import { tmpdir } from 'node:os';
import { claudeCode, createAiSdkMcpServer } from 'ai-sdk-provider-claude-code';

export type AgentEnv = {
  AGENT_PROVIDER: 'openai-compatible' | 'anthropic' | 'claude-code';
  AGENT_MODEL?: string;
  ANTHROPIC_API_KEY?: string;
  LLM_BASE_URL: string;
  LLM_MODEL?: string;
  LLM_API_KEY: string;
};

export type AgentConfig =
  | { configured: true; provider: AgentEnv['AGENT_PROVIDER']; model: string }
  | { configured: false; provider: AgentEnv['AGENT_PROVIDER']; missing: string[] };

/** What the agent would use, or which settings are missing. Never includes a key. */
export function agentConfig(e: AgentEnv): AgentConfig {
  const provider = e.AGENT_PROVIDER;
  // Claude Code signs in on its own (your Claude plan via `claude login`, or CLAUDE_CODE_OAUTH_TOKEN);
  // whether that works is only known when it runs.
  if (provider === 'claude-code') {
    return { configured: true, provider, model: e.AGENT_MODEL ?? 'sonnet' };
  }
  if (provider === 'anthropic') {
    const missing = [
      ...(e.ANTHROPIC_API_KEY ? [] : ['ANTHROPIC_API_KEY']),
      ...(e.AGENT_MODEL ? [] : ['AGENT_MODEL']),
    ];
    return missing.length || !e.AGENT_MODEL
      ? { configured: false, provider, missing }
      : { configured: true, provider, model: e.AGENT_MODEL };
  }
  const model = e.AGENT_MODEL ?? e.LLM_MODEL;
  return model
    ? { configured: true, provider, model }
    : { configured: false, provider, missing: ['AGENT_MODEL (or LLM_MODEL)'] };
}

/** The MCP server name the agent's tools are exposed under to Claude Code: `mcp__taskapp__<tool>`. */
export const CLAUDE_CODE_SERVER = 'taskapp';

/**
 * The language model for a configured agent. Claude Code runs its own tool loop, so it is given the
 * tools as an in-process MCP server and the instructions as its system prompt; nothing else.
 */
export function agentModel(
  e: AgentEnv,
  config: AgentConfig & { configured: true },
  run: { tools: ToolSet; system: string; maxTurns: number },
): LanguageModel {
  if (config.provider === 'claude-code') {
    return claudeCode(config.model, {
      systemPrompt: run.system,
      mcpServers: { [CLAUDE_CODE_SERVER]: createAiSdkMcpServer(CLAUDE_CODE_SERVER, run.tools) },
      // Only Task App's tools: no built-in tools at all (no shell, no files, no web).
      tools: [],
      allowedTools: Object.keys(run.tools).map((n) => `mcp__${CLAUDE_CODE_SERVER}__${n}`),
      // Anything that would ask for permission is denied (there is no one to ask mid-stream).
      permissionPrompts: 'none',
      // None of the machine's Claude Code settings, CLAUDE.md files, hooks or MCP servers.
      settingSources: [],
      cwd: tmpdir(),
      persistSession: false,
      verbatimPrompts: true,
      maxTurns: run.maxTurns,
      // Bill the Claude plan: an API key in the environment (even an empty one from .env) would take
      // precedence over the plan login in non-interactive mode.
      env: { ANTHROPIC_API_KEY: undefined, ANTHROPIC_AUTH_TOKEN: undefined },
    });
  }
  if (config.provider === 'anthropic') {
    return createAnthropic({ apiKey: e.ANTHROPIC_API_KEY })(config.model);
  }
  return createOpenAICompatible({
    name: 'agent',
    baseURL: e.LLM_BASE_URL,
    apiKey: e.LLM_API_KEY,
    supportsStructuredOutputs: true,
  })(config.model);
}

// --- Triage suggestions ----------------------------------------------------------------------------

export type SuggestionEnv = AgentEnv & { TRIAGE_SUGGESTIONS: 'on' | 'off' };

export type SuggestionConfig =
  | { available: true; provider: AgentEnv['AGENT_PROVIDER']; model: string }
  | { available: false; reason: string };

/**
 * Whether triage suggestions can run: the agent's model, unless turned off. Pure, like `agentConfig`.
 */
export function suggestionConfig(e: SuggestionEnv): SuggestionConfig {
  if (e.TRIAGE_SUGGESTIONS === 'off') {
    return { available: false, reason: 'Triage suggestions are off (TRIAGE_SUGGESTIONS=off)' };
  }
  const agent = agentConfig(e);
  if (!agent.configured) {
    return { available: false, reason: `No model configured (set ${agent.missing.join(', ')})` };
  }
  return { available: true, provider: agent.provider, model: agent.model };
}

/** A tool-less model for one structured call (triage suggestions), on the agent's provider. */
export function suggestionModel(
  e: AgentEnv,
  config: SuggestionConfig & { available: true },
): LanguageModel {
  if (config.provider === 'claude-code') {
    return claudeCode(config.model, {
      // Same lockdown as the agent chat, and no tools at all: one answer, nothing else.
      tools: [],
      allowedTools: [],
      permissionPrompts: 'none',
      settingSources: [],
      cwd: tmpdir(),
      persistSession: false,
      maxTurns: 1,
      env: { ANTHROPIC_API_KEY: undefined, ANTHROPIC_AUTH_TOKEN: undefined },
    });
  }
  return agentModel(
    e,
    { configured: true, provider: config.provider, model: config.model },
    {
      tools: {},
      system: '',
      maxTurns: 1,
    },
  );
}
