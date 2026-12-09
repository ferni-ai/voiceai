/**
 * Production imports relational memory through superhuman/relational-memory/;
 * services/memory exports it from memory/knowledge-graph. Both paths must reach
 * one definition (#4900).
 */
import { describe, expect, it } from 'vitest';

import { RelationalMemoryToken as viaMemory } from '../../../memory/knowledge-graph/index.js';
import { RelationalMemoryToken as viaSuperhuman } from '../types.js';

describe('relational memory: one definition behind both import paths', () => {
  it('both paths hand out the same RelationalMemoryToken symbol', () => {
    expect(viaSuperhuman).toBe(viaMemory);
  });
});
