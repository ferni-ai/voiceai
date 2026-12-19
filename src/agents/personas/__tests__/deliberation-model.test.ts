/**
 * DELIBERATION_DEEP: the deliberator thinks on a reasoning model at HIGH, and off it sends
 * exactly what it sent before (deliberation-model.ts, geminiThink in deliberation.ts).
 */
import { describe, expect, it, vi } from 'vitest';

const generateContent = vi.hoisted(() =>
  vi.fn(async (_req: unknown) => ({ text: '{"kind":"none"}' }))
);
vi.mock('../../../config/gemini-config.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../config/gemini-config.js')>()),
  getGeminiClient: async () => ({ models: { generateContent } }),
}));

import { Deliberator, geminiThink } from '../deliberation.js';
import { deliberationModel, deliberationTimeoutMs } from '../deliberation-model.js';

describe('deliberationModel, DELIBERATION_DEEP off', () => {
  it('is gemini-3.5-flash at LOW with 1024 + 300 output, as before', () => {
    expect(deliberationModel({})).toEqual({
      model: 'gemini-3.5-flash',
      thinkingConfig: { thinkingLevel: 'LOW' },
      maxOutputTokens: 1324,
    });
  });

  it('keeps DELIBERATION_MODEL and a 2.5 budget', () => {
    const env = { DELIBERATION_MODEL: 'gemini-2.5-flash', DELIBERATION_THINKING_BUDGET: '512' };
    expect(deliberationModel(env)).toEqual({
      model: 'gemini-2.5-flash',
      thinkingConfig: { thinkingBudget: 512 },
      maxOutputTokens: 812,
    });
  });

  it('ignores the deep knobs', () => {
    const env = {
      DELIBERATION_DEEP: 'off',
      DELIBERATION_DEEP_MODEL: 'x',
      DELIBERATION_THINKING_LEVEL: 'HIGH',
    };
    expect(deliberationModel(env).model).toBe('gemini-3.5-flash');
    expect(deliberationModel(env).thinkingConfig).toEqual({ thinkingLevel: 'LOW' });
  });
});

describe('deliberationModel, DELIBERATION_DEEP on', () => {
  const on = { DELIBERATION_DEEP: 'on' };

  it('is a reasoning model at HIGH with room to think', () => {
    expect(deliberationModel(on)).toEqual({
      model: 'gemini-3.1-pro-preview',
      thinkingConfig: { thinkingLevel: 'HIGH' },
      maxOutputTokens: 8192,
    });
  });

  it('takes a named level and model, and falls back to HIGH on a bad level', () => {
    const env = {
      ...on,
      DELIBERATION_DEEP_MODEL: 'gemini-4-pro',
      DELIBERATION_THINKING_LEVEL: 'medium',
    };
    expect(deliberationModel(env)).toMatchObject({ model: 'gemini-4-pro', thinkingConfig: { thinkingLevel: 'MEDIUM' } }); // prettier-ignore
    expect(deliberationModel({ ...on, DELIBERATION_THINKING_LEVEL: 'MAX' }).thinkingConfig).toEqual({ thinkingLevel: 'HIGH' }); // prettier-ignore
  });

  it('gives a 2.5 model a budget inside its output cap', () => {
    const env = {
      ...on,
      DELIBERATION_DEEP_MODEL: 'gemini-2.5-pro',
      DELIBERATION_DEEP_MAX_TOKENS: '4000',
    };
    expect(deliberationModel(env)).toEqual({
      model: 'gemini-2.5-pro',
      thinkingConfig: { thinkingBudget: 3700 },
      maxOutputTokens: 4000,
    });
  });

  it('never gives a 2.5 model a negative budget from a small cap', () => {
    const env = {
      ...on,
      DELIBERATION_DEEP_MODEL: 'gemini-2.5-pro',
      DELIBERATION_DEEP_MAX_TOKENS: '200',
    };
    expect(deliberationModel(env)).toEqual({
      model: 'gemini-2.5-pro',
      thinkingConfig: { thinkingBudget: 1024 },
      maxOutputTokens: 1324,
    });
  });
});

describe('geminiThink sends the chosen model', () => {
  const sent = () => generateContent.mock.calls.at(-1)?.[0] as { model: string; config: Record<string, unknown> }; // prettier-ignore

  it.each([
    [{}, 'gemini-3.5-flash', { thinkingLevel: 'LOW' }, 1324],
    [{ DELIBERATION_DEEP: 'on' }, 'gemini-3.1-pro-preview', { thinkingLevel: 'HIGH' }, 8192],
  ])('env %j -> %s', async (env, model, thinkingConfig, maxOutputTokens) => {
    await geminiThink(env)('system', 'prompt', new AbortController().signal);
    expect(sent().model).toBe(model);
    expect(sent().config).toMatchObject({
      thinkingConfig,
      maxOutputTokens,
      responseMimeType: 'application/json',
    });
  });
});

describe('deliberationTimeoutMs', () => {
  it('is 15s off, 45s on, and an env wait on the deep path only, never under 15s', () => {
    expect(deliberationTimeoutMs({})).toBe(15_000);
    expect(deliberationTimeoutMs({ DELIBERATION_DEEP_TIMEOUT_MS: '90000' })).toBe(15_000);
    const on = { DELIBERATION_DEEP: 'on' };
    expect(deliberationTimeoutMs(on)).toBe(45_000);
    expect(deliberationTimeoutMs({ ...on, DELIBERATION_DEEP_TIMEOUT_MS: '90000' })).toBe(90_000);
    expect(deliberationTimeoutMs({ ...on, DELIBERATION_DEEP_TIMEOUT_MS: '500' })).toBe(15_000);
    expect(deliberationTimeoutMs({ ...on, DELIBERATION_DEEP_TIMEOUT_MS: 'soon' })).toBe(45_000);
  });
});

describe('the deliberator waits for a deep thought', () => {
  const WEIGHTY =
    "I got the offer in Denver, it's more money and the job I always said I wanted, but my mom just moved in with us and I keep putting off telling her.";
  const exchange = [
    { speaker: 'user' as const, text: WEIGHTY },
    { speaker: 'ferni' as const, text: 'Huh, Denver.' },
  ];
  const slow = async (deep: boolean, waitMs: number): Promise<number> => {
    vi.useFakeTimers();
    try {
      if (deep) vi.stubEnv('DELIBERATION_DEEP', 'on');
      const d = new Deliberator({ sessionId: 's', think: async () => new Promise(() => {}) });
      void d.observe(exchange, null);
      await vi.advanceTimersByTimeAsync(waitMs);
      return d.summary().failed;
    } finally {
      vi.unstubAllEnvs();
      vi.useRealTimers();
    }
  };

  it('aborts at 15s off, but lets a deep thought run past 15s and aborts it at 45s', async () => {
    expect(await slow(false, 16_000)).toBe(1);
    expect(await slow(true, 16_000)).toBe(0);
    expect(await slow(true, 46_000)).toBe(1);
  });
});
