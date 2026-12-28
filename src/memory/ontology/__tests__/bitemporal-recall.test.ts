import { describe, expect, it } from 'vitest';

import {
  supersedeContradictingClaims,
  type BiTemporalClaim,
} from '../use-cases/bitemporal-recall.js';

describe('bitemporal-recall', () => {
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
  };

  it('automatically closes validTo on contradicting active claims while preserving history', () => {
    const result = supersedeContradictingClaims([oldCity], newCity);
    expect(result.supersededIds).toEqual(['claim-1']);
    expect(result.updatedClaims).toHaveLength(2);
    expect(result.updatedClaims[0]?.validTo).toBe('2026-06-01T00:00:00Z');
    expect(result.updatedClaims[0]?.supersededBy).toBe('claim-2');
    expect(result.updatedClaims[1]?.validTo).toBeNull();
  });
});
