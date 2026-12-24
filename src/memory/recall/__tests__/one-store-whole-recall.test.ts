/**
 * ONE_STORE_WHOLE_RECALL (#3682): one-store recall reads every current claim, newest
 * learned first, instead of the 300 last confirmed. A backfill re-confirms old facts, which
 * pushed new ones out of the 300. Only the newest 300 are embedded.
 *
 * Fictional fixtures only.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { initialBelief } from '../../domain/belief.js';
import { buildProvenanceSpan } from '../../domain/provenance.js';
import { FACT_VERSION } from '../../facts/fact.js';
import { readCanonicalRecallFacts, type RawCanonicalFactDoc } from '../one-store-reader.js';
import { factItems } from '../stored-fact-vectors.js';
import type { RecallFact } from '../session-recall.js';

const day = (n: number): string => new Date(Date.UTC(2023, 9, 1) + n * 3_600_000).toISOString();
const RECONFIRMED = '2024-06-22T04:00:00.000Z';

/** Claim n was learned at hour n; the oldest 300 were all re-confirmed by a backfill. */
function claim(n: number): RawCanonicalFactDoc {
  const span = buildProvenanceSpan({ speaker: 'system_inference', sourceKind: 'backfill', utteredAt: day(n), kind: 'claim' }); // prettier-ignore
  return {
    id: `c${n}`,
    data: {
      v: FACT_VERSION, subjectId: 'self', attribute: 'other', value: `hobby ${n}: marble number ${n}`,
      validFrom: null, validTo: null, learnedAt: day(n), retiredAt: null, supersededBy: null,
      sourceEpisodeId: null, source: 'dynamic_facts', provenance: 'inferred', confidence: 0.8,
      sensitive: false, forgottenAt: null, lastConfirmedAt: n < 300 ? RECONFIRMED : day(n),
      provenanceSpan: span, corroborations: [],
      belief: initialBelief({ kind: 'claim', speaker: 'system_inference', confidence: 0.8 }),
      epistemicState: 'asserted', agmLastOp: 'EXP', scope: [], supersedesIds: [],
      contradictsIds: [], derivedFromIds: [], confirmationState: 'not_required',
      retractedByUser: false, sourceRefs: [],
    }, // prettier-ignore
  };
}

const docs = Array.from({ length: 450 }, (_, n) => claim(n));
const NOW = Date.parse('2024-06-22T05:00:00.000Z');

describe('ONE_STORE_WHOLE_RECALL', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('recalls every claim, newest learned first', () => {
    const { facts } = readCanonicalRecallFacts(docs, [], { env: { ONE_STORE_WHOLE_RECALL: 'on' }, nowMs: NOW }); // prettier-ignore
    expect(facts).toHaveLength(450);
    expect(facts[0].value).toBe('marble number 449');
  });

  it('off: 300 last confirmed, so re-confirmed old facts push the newest out, as on main', () => {
    const { facts } = readCanonicalRecallFacts(docs, [], { env: {}, nowMs: NOW });
    expect(facts).toHaveLength(300);
    expect(facts.some((f) => f.value === 'marble number 449')).toBe(false);
  });

  it('embeds only the newest 300 of a whole-store snapshot', () => {
    const facts: RecallFact[] = Array.from({ length: 450 }, (_, n) => ({ entity: 'user', key: 'hobby', value: `marble ${n}`, confidence: 0.8 })); // prettier-ignore
    vi.stubEnv('ONE_STORE_WHOLE_RECALL', 'on');
    expect(factItems(facts, undefined)).toHaveLength(300);
    vi.unstubAllEnvs();
    expect(factItems(facts, undefined)).toHaveLength(450);
  });
});
