import { describe, expect, it } from 'vitest';
import {
  queryBiTemporalFacts,
  upsertBiTemporalFact,
  type BiTemporalFact,
} from '../bitemporal-supersession.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const T0 = 1_700_000_000_000;

describe('bitemporal-supersession', () => {
  it('supersedes contradicting facts and supports point-in-time asOfMs queries', () => {
    let ledger: readonly BiTemporalFact[] = [];
    const first = upsertBiTemporalFact(ledger, {
      factId: 'f1',
      entity: 'User',
      attribute: 'city',
      value: 'Austin',
      provenance: 'user_explicit',
      confidence: 0.95,
      validFromMs: T0,
      recordedAtMs: T0,
    });
    expect(first.outcome).toBe('inserted');
    ledger = first.facts;

    const moved = upsertBiTemporalFact(ledger, {
      factId: 'f2',
      entity: 'User',
      attribute: 'city',
      value: 'Seattle',
      provenance: 'user_explicit',
      confidence: 0.95,
      validFromMs: T0 + 10 * DAY_MS,
      recordedAtMs: T0 + 10 * DAY_MS,
    });
    expect(moved.outcome).toBe('superseded');
    expect(moved.supersededFactIds).toEqual(['f1']);
    ledger = moved.facts;

    const historical = queryBiTemporalFacts(ledger, {
      text: 'city',
      asOfMs: T0 + 5 * DAY_MS,
    });
    expect(historical).toHaveLength(1);
    expect(historical[0].fact.value).toBe('Austin');

    const current = queryBiTemporalFacts(ledger, {
      text: 'city',
      asOfMs: T0 + 15 * DAY_MS,
    });
    expect(current).toHaveLength(1);
    expect(current[0].fact.value).toBe('Seattle');
  });

  it('holds low-authority inferred contradictions without overwriting user_explicit truth and reinforces matching claims', () => {
    const first = upsertBiTemporalFact([], {
      factId: 'f1',
      entity: 'User',
      attribute: 'diet',
      value: 'vegetarian',
      provenance: 'user_explicit',
      confidence: 0.9,
      validFromMs: T0,
      recordedAtMs: T0,
    });

    const lowTrustConflict = upsertBiTemporalFact(first.facts, {
      factId: 'f2',
      entity: 'User',
      attribute: 'diet',
      value: 'keto',
      provenance: 'inferred',
      confidence: 0.7,
      validFromMs: T0 + DAY_MS,
      recordedAtMs: T0 + DAY_MS,
    });
    expect(lowTrustConflict.outcome).toBe('contradiction_held');
    expect(lowTrustConflict.activeFactId).toBe('f1');

    const reinforced = upsertBiTemporalFact(lowTrustConflict.facts, {
      factId: 'f3',
      entity: 'User',
      attribute: 'diet',
      value: 'vegetarian',
      provenance: 'tool_verified',
      confidence: 0.9,
      validFromMs: T0 + 2 * DAY_MS,
      recordedAtMs: T0 + 2 * DAY_MS,
    });
    expect(reinforced.outcome).toBe('reinforced');
    expect(reinforced.facts[0].confidence).toBeCloseTo(0.95, 4);
  });
});
