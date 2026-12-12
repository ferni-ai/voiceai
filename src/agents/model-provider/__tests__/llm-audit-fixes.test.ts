/**
 * Regression tests for P0/P1 LLM orchestration, thinking level, and pricing fixes:
 * - Gemini 3.x classifiers use thinkingLevel (never thinkingBudget: 0)
 * - cost-tracking.ts prices Gemini 3.5 Flash / Flash-Lite accurately
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { minimalThinkingFor } from '../../../config/thinking-defaults.js';
import { getSnapshot, recordLLMCost } from '../../../services/observability/cost-tracking.js';

describe('Gemini 3.x minimal thinking defaults', () => {
  it('uses thinkingLevel for 3.x/4.x and thinkingBudget: 0 only for 2.5 Flash', () => {
    expect(minimalThinkingFor('gemini-3.5-flash-lite')).toEqual({ thinkingLevel: 'MINIMAL' });
    expect(minimalThinkingFor('gemini-3.5-flash')).toEqual({ thinkingLevel: 'MINIMAL' });
    expect(minimalThinkingFor('gemini-3.8-live')).toEqual({ thinkingLevel: 'LOW' });
    expect(minimalThinkingFor('gemini-2.5-flash')).toEqual({ thinkingBudget: 0 });
  });
});

describe('Gemini 3.5 pricing in cost-tracking', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-12T12:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('prices gemini-3.5-flash and gemini-3.5-flash-lite accurately without fallback distortion', () => {
    const before = getSnapshot().costByModel;
    recordLLMCost('gemini-3.5-flash', 1_000_000, 1_000_000);
    recordLLMCost('gemini-3.5-flash-lite', 1_000_000, 1_000_000);
    const after = getSnapshot().costByModel;
    const flashCost = (after['gemini-3.5-flash'] ?? 0) - (before['gemini-3.5-flash'] ?? 0);
    const liteCost = (after['gemini-3.5-flash-lite'] ?? 0) - (before['gemini-3.5-flash-lite'] ?? 0);
    expect(flashCost).toBeGreaterThan(0);
    expect(liteCost).toBeGreaterThan(0);
    // Fallback pricing is $5+$15=$20/1M; real Gemini 3.5 Flash pricing is lower than fallback
    expect(flashCost).toBeLessThan(20);
    expect(liteCost).toBeLessThan(flashCost);
  });
});
