import { describe, expect, it } from 'vitest';

import { resolveBiTemporalBeliefs, type BiTemporalClaim } from '../bitemporal-belief-resolver.js';

const T0 = 1_700_000_000_000;
const DAY = 86_400_000;

describe('bitemporal-belief-resolver', () => {
  it('supersedes an overlapping contradicting claim and closes its validTo window', () => {
    const claims: BiTemporalClaim[] = [
      {
        claimId: 'c1',
        subjectId: 'user-1',
        predicate: 'lives_in',
        value: 'Austin',
        validFromMs: T0,
        validToMs: null,
        recordedAtMs: T0,
        confidence: 0.9,
        sourceId: 'call-1',
      },
      {
        claimId: 'c2',
        subjectId: 'user-1',
        predicate: 'lives_in',
        value: 'Denver',
        validFromMs: T0 + 10 * DAY,
        validToMs: null,
        recordedAtMs: T0 + 10 * DAY,
        confidence: 0.95,
        sourceId: 'call-2',
      },
    ];

    const report = resolveBiTemporalBeliefs(claims, {
      asOfValidMs: T0 + 15 * DAY,
      asOfTxMs: T0 + 15 * DAY,
    });

    expect(report.contradictionCount).toBe(1);
    expect(report.activeTruths).toHaveLength(1);
    expect(report.activeTruths[0]?.claimId).toBe('c2');
    const c1 = report.ledger.find((r) => r.claimId === 'c1');
    expect(c1?.status).toBe('superseded');
    expect(c1?.supersededBy).toBe('c2');
    expect(c1?.validToMs).toBe(T0 + 10 * DAY);
  });

  it('reconstructs historical belief state via transaction-time asOfTxMs travel', () => {
    const claims: BiTemporalClaim[] = [
      {
        claimId: 'c1',
        subjectId: 'user-1',
        predicate: 'employer',
        value: 'Acme',
        validFromMs: T0,
        validToMs: null,
        recordedAtMs: T0 + DAY,
        confidence: 0.85,
        sourceId: 'call-1',
      },
      {
        claimId: 'c2',
        subjectId: 'user-1',
        predicate: 'employer',
        value: 'Globex',
        validFromMs: T0 + 2 * DAY,
        validToMs: null,
        recordedAtMs: T0 + 20 * DAY,
        confidence: 0.92,
        sourceId: 'call-9',
      },
    ];

    const pastView = resolveBiTemporalBeliefs(claims, {
      asOfValidMs: T0 + 5 * DAY,
      asOfTxMs: T0 + 10 * DAY,
    });
    expect(pastView.contradictionCount).toBe(0);
    expect(pastView.activeTruths).toHaveLength(1);
    expect(pastView.activeTruths[0]?.value).toBe('Acme');
  });

  it('keeps non-overlapping historical facts without marking contradiction', () => {
    const claims: BiTemporalClaim[] = [
      {
        claimId: 'c1',
        subjectId: 'user-1',
        predicate: 'goal',
        value: 'Run 5k',
        validFromMs: T0,
        validToMs: T0 + 5 * DAY,
        recordedAtMs: T0,
        confidence: 0.9,
        sourceId: 'call-1',
      },
      {
        claimId: 'c2',
        subjectId: 'user-1',
        predicate: 'goal',
        value: 'Run 10k',
        validFromMs: T0 + 6 * DAY,
        validToMs: null,
        recordedAtMs: T0 + 6 * DAY,
        confidence: 0.9,
        sourceId: 'call-2',
      },
    ];

    const report = resolveBiTemporalBeliefs(claims, {
      asOfValidMs: T0 + 10 * DAY,
      asOfTxMs: T0 + 10 * DAY,
    });
    expect(report.contradictionCount).toBe(0);
    expect(report.activeTruths.map((t) => t.claimId)).toEqual(['c2']);
    expect(report.ledger.find((r) => r.claimId === 'c1')?.status).toBe('expired');
  });

  it('preserves independent predicates for the same subject concurrently', () => {
    const claims: BiTemporalClaim[] = [
      {
        claimId: 'p1',
        subjectId: 'user-1',
        predicate: 'sleep_target',
        value: '8h',
        validFromMs: T0,
        validToMs: null,
        recordedAtMs: T0,
        confidence: 0.9,
        sourceId: 'call-1',
      },
      {
        claimId: 'p2',
        subjectId: 'user-1',
        predicate: 'wake_time',
        value: '06:30',
        validFromMs: T0,
        validToMs: null,
        recordedAtMs: T0,
        confidence: 0.88,
        sourceId: 'call-1',
      },
    ];

    const report = resolveBiTemporalBeliefs(claims, {
      asOfValidMs: T0 + DAY,
      asOfTxMs: T0 + DAY,
    });
    expect(report.contradictionCount).toBe(0);
    expect(report.activeTruths).toHaveLength(2);
  });
});
