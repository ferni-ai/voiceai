/**
 * Production imports relational memory through superhuman/relational-memory/;
 * services/memory exports it from memory/knowledge-graph. Both paths must reach
 * one definition (#4900).
 */
import { describe, expect, it } from 'vitest';

import { RelationalMemoryToken as viaMemory } from '../../../memory/knowledge-graph/index.js';
import { RelationalMemoryToken as viaSuperhuman } from '../types.js';
import { getRelationalMemory as engineViaMemory } from '../../../memory/knowledge-graph/engine.js';
import { getRelationalMemory as engineViaSuperhuman } from '../engine.js';

describe('relational memory: one definition behind both import paths', () => {
  it('both paths hand out the same RelationalMemoryToken symbol', () => {
    expect(viaSuperhuman).toBe(viaMemory);
  });

  it('both engine paths hand out the same singleton, so a write on one is read on the other', async () => {
    expect(engineViaSuperhuman()).toBe(engineViaMemory());
    await engineViaSuperhuman().addMilestone('user-one-definition', {
      type: 'expressed-gratitude',
      description: 'made-up milestone',
      occurredAt: new Date('2026-01-02T03:04:05Z'),
      sessionId: 'session-1',
      impactScore: 0.7,
    });
    const seen = await engineViaMemory().getRelationalMemory('user-one-definition');
    expect(seen?.milestones.map((m) => m.type)).toEqual(['expressed-gratitude']);
  });
});
