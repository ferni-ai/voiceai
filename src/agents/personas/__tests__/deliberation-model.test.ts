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

import { geminiThink } from '../deliberation.js';
import { deliberationModel } from '../deliberation-model.js';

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
