import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agentConfig, suggestionConfig, type AgentEnv } from './agent-model';

const base: AgentEnv = {
  AGENT_PROVIDER: 'openai-compatible',
  LLM_BASE_URL: 'http://localhost:11434/v1',
  LLM_API_KEY: 'ollama',
};

test('agentConfig: openai-compatible uses AGENT_MODEL, else LLM_MODEL, else not configured', () => {
  assert.deepEqual(agentConfig({ ...base, LLM_MODEL: 'qwen3' }), {
    configured: true,
    provider: 'openai-compatible',
    model: 'qwen3',
  });
  assert.equal(
    (agentConfig({ ...base, LLM_MODEL: 'qwen3', AGENT_MODEL: 'llama' }) as { model: string }).model,
    'llama',
  );
  const none = agentConfig(base);
  assert.equal(none.configured, false);
  assert.ok(!none.configured && none.missing.length === 1);
});

test('agentConfig: anthropic needs both a key and a model, and never reports the key', () => {
  const a = { ...base, AGENT_PROVIDER: 'anthropic' as const, LLM_MODEL: 'qwen3' };
  assert.deepEqual(agentConfig({ ...a, AGENT_MODEL: 'claude-sonnet-5-5' }), {
    configured: false,
    provider: 'anthropic',
    missing: ['ANTHROPIC_API_KEY'],
  });
  assert.deepEqual(agentConfig({ ...a, ANTHROPIC_API_KEY: 'sk-secret' }), {
    configured: false,
    provider: 'anthropic',
    missing: ['AGENT_MODEL'],
  });
  const ok = agentConfig({
    ...a,
    ANTHROPIC_API_KEY: 'sk-secret',
    AGENT_MODEL: 'claude-sonnet-5-5',
  });
  assert.deepEqual(ok, { configured: true, provider: 'anthropic', model: 'claude-sonnet-5-5' });
  assert.ok(!JSON.stringify(ok).includes('sk-secret'));
});

test('agentConfig: claude-code needs no key (it uses the Claude Code login) and defaults to sonnet', () => {
  const c = { ...base, AGENT_PROVIDER: 'claude-code' as const };
  assert.deepEqual(agentConfig(c), { configured: true, provider: 'claude-code', model: 'sonnet' });
  assert.equal((agentConfig({ ...c, AGENT_MODEL: 'opus' }) as { model: string }).model, 'opus');
});

test('suggestionConfig: follows the agent model, and TRIAGE_SUGGESTIONS=off wins', () => {
  const on = { ...base, TRIAGE_SUGGESTIONS: 'on' as const };
  assert.deepEqual(suggestionConfig({ ...on, LLM_MODEL: 'qwen3' }), {
    available: true,
    provider: 'openai-compatible',
    model: 'qwen3',
  });
  const none = suggestionConfig(on);
  assert.ok(!none.available && /No model configured/.test(none.reason));
  const off = suggestionConfig({ ...on, LLM_MODEL: 'qwen3', TRIAGE_SUGGESTIONS: 'off' });
  assert.ok(!off.available && /off/.test(off.reason));
  assert.deepEqual(suggestionConfig({ ...on, AGENT_PROVIDER: 'claude-code' }), {
    available: true,
    provider: 'claude-code',
    model: 'sonnet',
  });
  const anth = suggestionConfig({ ...on, AGENT_PROVIDER: 'anthropic', AGENT_MODEL: 'm' });
  assert.ok(!anth.available && /ANTHROPIC_API_KEY/.test(anth.reason));
});
