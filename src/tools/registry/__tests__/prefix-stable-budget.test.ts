import { describe, expect, it } from 'vitest';
import { evaluatePrefixStability, planPrefixStableToolBudget } from '../prefix-stable-budget.js';

describe('prefix-stable-budget', () => {
  const candidates = [
    { id: 'zTool', domain: 'information', description: 'Lookup z', priority: 10 },
    { id: 'aCore', domain: 'memory', description: 'Core A', estimatedTokens: 100 },
    { id: 'mCore', domain: 'calendar', description: 'Core M', estimatedTokens: 120 },
    {
      id: 'bDynamic',
      domain: 'productivity',
      description: 'Dynamic B',
      priority: 50,
      estimatedTokens: 90,
    },
    {
      id: 'cDynamic',
      domain: 'productivity',
      description: 'Dynamic C',
      priority: 50,
      estimatedTokens: 90,
    },
    {
      id: 'heavyDynamic',
      domain: 'research',
      description: 'Heavy',
      priority: 5,
      estimatedTokens: 400,
    },
  ];

  it('locks core tools in byte-stable sorted prefix order and yields identical fingerprints regardless of input order', () => {
    const planA = planPrefixStableToolBudget({
      candidates,
      coreToolIds: ['mCore', 'aCore'],
      maxDynamicTools: 3,
      maxTotalSchemaTokens: 500,
    });
    const planB = planPrefixStableToolBudget({
      candidates: [...candidates].reverse(),
      coreToolIds: ['aCore', 'mCore'],
      maxDynamicTools: 3,
      maxTotalSchemaTokens: 500,
    });

    expect(planA.coreTools.map((t) => t.id)).toEqual(['aCore', 'mCore']);
    expect(planA.dynamicTools.map((t) => t.id)).toEqual(['bDynamic', 'cDynamic', 'zTool']);
    expect(planA.droppedToolIds).toEqual(['heavyDynamic']);
    expect(planA.orderedToolIds).toEqual(['aCore', 'mCore', 'bDynamic', 'cDynamic', 'zTool']);
    expect(planA.prefixFingerprint).toBe(planB.prefixFingerprint);
    expect(planA.prefixFingerprint).toHaveLength(16);
    expect(planA.coreTokens).toBe(220);
  });

  it('enforces strict schema token budget and reports prefix stability vs churn', () => {
    const tight = planPrefixStableToolBudget({
      candidates,
      coreToolIds: ['aCore', 'mCore'],
      maxDynamicTools: 5,
      maxTotalSchemaTokens: 320,
    });

    expect(tight.dynamicTools.map((t) => t.id)).toEqual(['bDynamic']);
    expect(tight.totalTokens).toBeLessThanOrEqual(320);

    const same = evaluatePrefixStability(tight.prefixFingerprint, tight.prefixFingerprint);
    expect(same.cacheCompatible).toBe(true);
    expect(same.prefixChurn).toBe(false);

    const churned = evaluatePrefixStability('0000000000000000', tight.prefixFingerprint);
    expect(churned.cacheCompatible).toBe(false);
    expect(churned.prefixChurn).toBe(true);

    const firstTurn = evaluatePrefixStability(null, tight.prefixFingerprint);
    expect(firstTurn.cacheCompatible).toBe(false);
    expect(firstTurn.prefixChurn).toBe(false);
  });
});
