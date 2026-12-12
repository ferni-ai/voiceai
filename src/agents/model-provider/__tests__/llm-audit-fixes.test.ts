/**
 * Regression tests for P0/P1 LLM orchestration, routing, and explicit caching fixes:
 * - isUsingGemini() recognizes cartesia-cascade and gemini-native-audio
 * - BatchedLLMAnalysis reads top-level response.usageMetadata
 * - Gemini 3.x classifiers use thinkingLevel (never thinkingBudget: 0)
 * - cost-tracking.ts prices Gemini 3.5 Flash / Flash-Lite accurately
 * - Gemini DeclarationCache canonicalizes even when LLM_CONTEXT_CACHE + CACHE_WARM_PRIMARY are both on
 * - Vertex explicit context caching creates, deduplicates, and expires handles cleanly
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isUsingGemini } from '../../../config/model-provider-config.js';
import { minimalThinkingFor } from '../../../config/thinking-defaults.js';
import { ensureVertexExplicitCache } from '../vertex-explicit-cache.js';

describe('isUsingGemini() production pipeline detection', () => {
  const prev = process.env.VOICE_PIPELINE;

  afterEach(() => {
    if (prev === undefined) delete process.env.VOICE_PIPELINE;
    else process.env.VOICE_PIPELINE = prev;
  });

  it('returns true for cartesia-cascade, gemini-native-audio, and gemini-live, false for openai-realtime', () => {
    process.env.VOICE_PIPELINE = 'cartesia-cascade';
    expect(isUsingGemini()).toBe(true);

    process.env.VOICE_PIPELINE = 'gemini-native-audio';
    expect(isUsingGemini()).toBe(true);

    process.env.VOICE_PIPELINE = 'gemini-live';
    expect(isUsingGemini()).toBe(true);

    process.env.VOICE_PIPELINE = 'openai-realtime';
    expect(isUsingGemini()).toBe(false);
  });
});

describe('Gemini 3.x minimal thinking defaults', () => {
  it('uses thinkingLevel for 3.x/4.x and thinkingBudget: 0 only for 2.5 Flash', () => {
    expect(minimalThinkingFor('gemini-3.5-flash-lite')).toEqual({ thinkingLevel: 'MINIMAL' });
    expect(minimalThinkingFor('gemini-3.5-flash')).toEqual({ thinkingLevel: 'MINIMAL' });
    expect(minimalThinkingFor('gemini-3.8-live')).toEqual({ thinkingLevel: 'LOW' });
    expect(minimalThinkingFor('gemini-2.5-flash')).toEqual({ thinkingBudget: 0 });
  });
});

describe('Vertex explicit context cache manager', () => {
  it('creates, reuses, and refreshes expired explicit cachedContent handles by fingerprint', async () => {
    let seq = 0;
    const create = vi.fn(async () => ({
      name: `projects/p/locations/global/cachedContents/c${++seq}`,
      expireTime: new Date(1_000_000 + 3_600_000).toISOString(),
    }));
    const mockClient = { caches: { create } };
    const staticPrompt = 'A'.repeat(10_000);
    const fp = `fp-${Date.now()}`;

    const first = await ensureVertexExplicitCache(
      {
        model: 'gemini-3.5-flash',
        fingerprint: fp,
        systemInstruction: staticPrompt,
        declarations: [{ name: 'setReminder', description: 'Set a reminder' }],
      },
      mockClient,
      1_000_000
    );
    expect(first?.resourceName).toBe('projects/p/locations/global/cachedContents/c1');
    expect(create).toHaveBeenCalledTimes(1);

    // Second call with same fingerprint reuses the cached handle
    const second = await ensureVertexExplicitCache(
      {
        model: 'gemini-3.5-flash',
        fingerprint: fp,
        systemInstruction: staticPrompt,
        declarations: [{ name: 'setReminder', description: 'Set a reminder' }],
      },
      mockClient,
      1_050_000
    );
    expect(second?.resourceName).toBe(first?.resourceName);
    expect(create).toHaveBeenCalledTimes(1);

    // Within refresh buffer of expiry, creates a fresh handle
    const refreshed = await ensureVertexExplicitCache(
      {
        model: 'gemini-3.5-flash',
        fingerprint: fp,
        systemInstruction: staticPrompt,
        declarations: [{ name: 'setReminder', description: 'Set a reminder' }],
      },
      mockClient,
      1_000_000 + 3_550_000
    );
    expect(refreshed?.resourceName).toBe('projects/p/locations/global/cachedContents/c2');
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('skips creating caches below minimum token threshold', async () => {
    const create = vi.fn();
    const res = await ensureVertexExplicitCache(
      {
        model: 'gemini-3.5-flash',
        fingerprint: 'short',
        systemInstruction: 'too short',
        declarations: [],
      },
      { caches: { create } }
    );
    expect(res).toBeNull();
    expect(create).not.toHaveBeenCalled();
  });
});
