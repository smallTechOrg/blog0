import { describe, expect, it } from 'vitest';

import { ChatClient, LlmError, parseJsonReply } from '@/server/llm';
import { evalAiProvider, LLM_DEFAULTS, llmKeyStatus, PENDING_KEY_REASON } from '@/server/llm/key';

describe('@/server/llm', () => {
  it('exports the one chat client (SMA-44: no env-built singleton — the provider comes from the site)', async () => {
    const mod = await import('@/server/llm');
    expect(ChatClient).toBeTypeOf('function');
    expect(LlmError).toBeTypeOf('function');
    expect(parseJsonReply).toBeTypeOf('function');
    expect(Object.keys(mod)).not.toContain('getLlmClient');
  });
});

describe('llmKeyStatus', () => {
  it('flags absent and placeholder keys so real-key tests report PENDING KEY', () => {
    expect(llmKeyStatus(undefined)).toBe('missing');
    expect(llmKeyStatus('  ')).toBe('missing');
    expect(llmKeyStatus('replace-with-your-router0-key')).toBe('placeholder');
    expect(llmKeyStatus('pending-placeholder')).toBe('placeholder');
    expect(llmKeyStatus('r0-key-0123456789abcdef')).toBe('real');
    expect(PENDING_KEY_REASON).toBe('PENDING KEY: BLOG0_LLM_API_KEY not set');
  });
});

describe('evalAiProvider', () => {
  it('is router0 (OpenAI-compatible) with claude-haiku-4-5 by default; env overrides', () => {
    expect(evalAiProvider({ BLOG0_LLM_API_KEY: ' k ' })).toEqual({ ...LLM_DEFAULTS, apiKey: 'k' });
    expect(evalAiProvider({ BLOG0_LLM_BASE_URL: 'https://x.test/v1', BLOG0_LLM_MODEL: 'm' })).toEqual({ baseUrl: 'https://x.test/v1', model: 'm', apiKey: '' });
  });
});
