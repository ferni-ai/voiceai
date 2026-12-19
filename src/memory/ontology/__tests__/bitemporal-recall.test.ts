import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  rankBiTemporalHybridRecall,
  supersedeContradictingClaims,
  type BiTemporalClaim,
} from '../use-cases/bitemporal-recall.js';

describe('bitemporal-recall', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-15T12:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const oldCity: BiTemporalClaim = {
    id: 'claim-1',
    subjectKey: 'user:self',
    predicate: 'lives_in',
    value: 'Austin',
    text: 'User lives in Austin Texas',
    validFrom: '2025-01-01T00:00:00Z',
    validTo: null,
    recordedAt: '2025-01-01T00:00:00Z',
    confidence: 0.9,
    embedding: [0.9, 0.1, 0.0],
  };

  const newCity: BiTemporalClaim = {
    id: 'claim-2',
    subjectKey: 'user:self',
    predicate: 'lives_in',
    value: 'Seattle',
    text: 'User moved to Seattle Washington',
    validFrom: '2026-06-01T00:00:00Z',
    validTo: null,
    recordedAt: '2026-06-01T00:00:00Z',
    confidence: 0.95,
    embedding: [0.85, 0.15, 0.0],
  };

  it('automatically closes validTo on contradicting active claims while preserving history', () => {
    const result = supersedeContradictingClaims([oldCity], newCity);
    expect(result.supersededIds).toEqual(['claim-1']);
    expect(result.updatedClaims).toHaveLength(2);
    expect(result.updatedClaims[0]?.validTo).toBe('2026-06-01T00:00:00Z');
    expect(result.updatedClaims[0]?.supersededBy).toBe('claim-2');
    expect(result.updatedClaims[1]?.validTo).toBeNull();
  });

  it('excludes superseded claims from current recall while supporting point-in-time queries', () => {
    const { updatedClaims } = supersedeContradictingClaims([oldCity], newCity);

    const current = rankBiTemporalHybridRecall(updatedClaims, {
      queryText: 'where does user live city',
      queryEmbedding: [0.88, 0.12, 0.0],
      asOfIso: '2026-12-01T00:00:00Z',
    });
    expect(current.map((r) => r.claim.id)).toEqual(['claim-2']);

    const historical = rankBiTemporalHybridRecall(updatedClaims, {
      queryText: 'where does user live Austin',
      asOfIso: '2025-06-01T00:00:00Z',
    });
    expect(historical.map((r) => r.claim.id)).toEqual(['claim-1']);
  });
});
