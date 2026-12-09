/**
 * The relational-memory index hands out the engine production runs
 * (superhuman/relational-memory/engine.ts, which turn-handler.ts imports). It
 * used to re-export a second copy in services/memory/knowledge-graph/ (#4900);
 * its tests, and the synthetic suite, import through this index.
 */
import { describe, expect, it } from 'vitest';

import * as engine from '../engine.js';
import * as relationalMemory from '../index.js';
import { RelationalMemoryToken } from '../types.js';

describe('relational memory: the index is the engine production runs', () => {
  it.each([
    'RelationalMemoryEngine',
    'getRelationalMemory',
    'createRelationalMemory',
    'resetRelationalMemory',
    'clearUserData',
  ] as const)('%s comes from superhuman/relational-memory/engine.ts', (name) => {
    expect(relationalMemory[name]).toBe(engine[name]);
  });

  it('getRelationalMemory through the index is the singleton production gets', () => {
    expect(relationalMemory.getRelationalMemory()).toBe(engine.getRelationalMemory());
  });

  it('RelationalMemoryToken is the superhuman types symbol', () => {
    expect(relationalMemory.RelationalMemoryToken).toBe(RelationalMemoryToken);
  });
});
