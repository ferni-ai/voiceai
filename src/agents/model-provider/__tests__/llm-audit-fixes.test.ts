/**
 * Regression tests for P0/P1 LLM orchestration, thinking level, and pricing fixes:
 * - Gemini 3.x classifiers use thinkingLevel (never thinkingBudget: 0)
 * - finops-prices.ts prices Gemini 3.5 Flash / Flash-Lite accurately
 */
import { describe, expect, it } from 'vitest';
import { minimalThinkingFor } from '../../../config/thinking-defaults.js';
import { PRICING } from '../../../services/observability/finops-prices.js';

describe('Gemini 3.x minimal thinking defaults', () => {
  it('uses thinkingLevel for 3.x/4.x and thinkingBudget: 0 only for 2.5 Flash', () => {
    expect(minimalThinkingFor('gemini-3.5-flash-lite')).toEqual({ thinkingLevel: 'MINIMAL' });
    expect(minimalThinkingFor('gemini-3.5-flash')).toEqual({ thinkingLevel: 'MINIMAL' });
    expect(minimalThinkingFor('gemini-3.8-live')).toEqual({ thinkingLevel: 'LOW' });
    expect(minimalThinkingFor('gemini-2.5-flash')).toEqual({ thinkingBudget: 0 });
  });
});

describe('Gemini 3.5 pricing in finops-prices', () => {
  it('prices gemini-3.5-flash and gemini-3.5-flash-lite accurately without fallback distortion', () => {
    const flash = PRICING.llm['gemini-3.5-flash'];
    const lite = PRICING.llm['gemini-3.5-flash-lite'];
    const flashPer1M = (flash.inputPer1KTokens + flash.outputPer1KTokens) * 1000;
    const litePer1M = (lite.inputPer1KTokens + lite.outputPer1KTokens) * 1000;
    expect(flashPer1M).toBeGreaterThan(0);
    expect(litePer1M).toBeGreaterThan(0);
    // Fallback pricing is $5+$15=$20/1M; real Gemini 3.5 Flash pricing is lower than fallback
    expect(flashPer1M).toBeLessThan(20);
    expect(litePer1M).toBeLessThan(flashPer1M);
  });
});
