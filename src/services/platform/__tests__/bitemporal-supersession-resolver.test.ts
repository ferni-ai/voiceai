import { describe, expect, it } from 'vitest';
import {
  resolveBiTemporalFacts,
  type BiTemporalFact,
} from '../bitemporal-supersession-resolver.js';

describe('resolveBiTemporalFacts', () => {
  it('closes stale fact validTo and links supersession chain when newer fact arrives', () => {
    const facts: BiTemporalFact[] = [
      {
        id: 'f1',
        subject: 'user',
        predicate: 'home_city',
        value: 'Austin',
        validFromMs: 1000,
        validToMs: null,
        recordedAtMs: 1000,
        confidence: 0.9,
        provenance: 'user_explicit',
      },
      {
        id: 'f2',
        subject: 'user',
        predicate: 'home_city',
        value: 'Seattle',
        validFromMs: 5000,
        validToMs: null,
        recordedAtMs: 5000,
        confidence: 0.85,
        provenance: 'user_explicit',
      },
    ];

    const report = resolveBiTemporalFacts(facts, 6000);
    expect(report.conflictGroupsResolved).toBe(1);
    expect(report.activeFacts).toHaveLength(1);
    expect(report.activeFacts[0]?.id).toBe('f2');
    expect(report.supersededFacts[0]?.validToMs).toBe(5000);
    expect(report.supersededFacts[0]?.supersededById).toBe('f2');
    expect(report.supersessionEdges[0]?.reason).toBe('newer_valid_from');
  });

  it('prefers higher provenance authority when validFrom timestamps tie', () => {
    const facts: BiTemporalFact[] = [
      {
        id: 'inf',
        subject: 'user',
        predicate: 'diet',
        value: 'keto',
        validFromMs: 2000,
        validToMs: null,
        recordedAtMs: 2000,
        confidence: 0.99,
        provenance: 'conversation_inferred',
      },
      {
        id: 'exp',
        subject: 'user',
        predicate: 'diet',
        value: 'mediterranean',
        validFromMs: 2000,
        validToMs: null,
        recordedAtMs: 2005,
        confidence: 0.8,
        provenance: 'user_explicit',
      },
    ];

    const report = resolveBiTemporalFacts(facts, 3000);
    expect(report.activeFacts[0]?.id).toBe('exp');
    expect(report.supersessionEdges[0]?.reason).toBe('higher_provenance');
  });

  it('supports point-in-time historical queries via asOfMs', () => {
    const facts: BiTemporalFact[] = [
      {
        id: 'old',
        subject: 'user',
        predicate: 'employer',
        value: 'Acme',
        validFromMs: 1000,
        validToMs: null,
        recordedAtMs: 1000,
        confidence: 0.9,
        provenance: 'user_explicit',
      },
      {
        id: 'future',
        subject: 'user',
        predicate: 'employer',
        value: 'Globex',
        validFromMs: 9000,
        validToMs: null,
        recordedAtMs: 9000,
        confidence: 0.9,
        provenance: 'user_explicit',
      },
    ];

    const report = resolveBiTemporalFacts(facts, 4000);
    expect(report.activeFacts[0]?.id).toBe('old');
    expect(report.supersededFacts).toHaveLength(0);
  });
});
