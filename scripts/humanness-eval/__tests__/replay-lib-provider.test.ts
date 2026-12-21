/**
 * promptingFor joins the prompts the way the live provider's modules say, not
 * by a fixed formula: a provider that keeps the base instructions out of the
 * agent prompt gets the persona prompt alone. The cascade (the live default)
 * puts both in, which replay-lib.test.ts pins; the live provider with that one
 * module changed is the other case. No model is called.
 */
import { describe, expect, it, vi } from 'vitest';

// The live provider with one change: its modules keep the base out of the agent prompt.
vi.mock('../../../src/agents/model-provider/factory.js', async (importOriginal) => {
  const real =
    await importOriginal<typeof import('../../../src/agents/model-provider/factory.js')>();
  return {
    ...real,
    getModelProvider: () => {
      const live = real.getModelProvider();
      return Object.assign(Object.create(live) as typeof live, {
        getPromptModules: () => ({
          ...live.getPromptModules(),
          modelInstructionsInAgentPrompt: false,
        }),
      });
    },
  };
});

import { HERE_ROOT, promptingFor } from '../replay-lib.js';

describe('promptingFor with a provider that leaves the base out of the agent prompt', () => {
  it('is the persona prompt alone, without the base instructions', async () => {
    const p = await promptingFor(HERE_ROOT, 'shaped');
    const loader = await import('../../../src/agents/personas/prompt-loader.js');
    const persona = await loader.loadSystemPrompt('ferni', 'voice_agent');
    const base = await loader.loadModelBaseInstructions();
    expect(base.trim()).not.toBe('');
    expect(p.system).toBe(persona);
    expect(p.system.includes(base.trim())).toBe(false);
  }, 60_000);
});
