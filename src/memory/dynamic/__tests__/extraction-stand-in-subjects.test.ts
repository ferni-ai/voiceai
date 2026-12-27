/**
 * FACT_STAND_IN_SUBJECTS: a fact whose subject stands in for no one ("They", "unnamed
 * entities") is not stored, at the chokepoint both writers share (deep extraction and the
 * after-call sweep). Facts about the caller ("User") and real people and things are kept.
 * Off: nothing changes.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sanitizeExtractionResult } from '../extraction-vector-docs.js';
import type { ExtractedFact } from '../deep-extraction-worker.js';

const log = { debug: () => undefined };
const fact = (entityName: string): ExtractedFact => ({
  entityName,
  factType: 'attribute',
  key: 'status',
  value: 'coming over Friday',
  confidence: 0.8,
});
const facts = ['They', 'unnamed entities', 'User', 'Dana', 'spiders'].map(fact);
const kept = (): string[] =>
  sanitizeExtractionResult({ entities: [], facts, relationships: [] }, 'u-1', log).facts.map(
    (f) => f.entityName
  );

afterEach(() => vi.unstubAllEnvs());

describe('FACT_STAND_IN_SUBJECTS', () => {
  it('drops facts about stand-ins when on', () => {
    vi.stubEnv('FACT_STAND_IN_SUBJECTS', 'on');
    expect(kept()).toEqual(['User', 'Dana', 'spiders']);
  });

  it('keeps every fact when off', () => {
    vi.stubEnv('FACT_STAND_IN_SUBJECTS', 'off');
    expect(kept()).toEqual(['They', 'unnamed entities', 'User', 'Dana', 'spiders']);
  });
});

describe('FACT_STAND_IN_SUBJECTS logging', () => {
  it('logs a count and the reason, never a dropped fact or its value', () => {
    vi.stubEnv('FACT_STAND_IN_SUBJECTS', 'on');
    const debug = vi.fn();
    sanitizeExtractionResult({ entities: [], facts, relationships: [] }, 'u-1', { debug });
    const logged = JSON.stringify(debug.mock.calls);
    expect(debug).toHaveBeenCalledWith(
      { userId: 'u-1', standIns: 2, reason: 'stand_in_subject' },
      expect.any(String)
    );
    expect(logged).not.toContain('coming over Friday');
    expect(logged).not.toContain('unnamed entities');
  });
});
