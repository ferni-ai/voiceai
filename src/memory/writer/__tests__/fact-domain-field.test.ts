import { describe, expect, it } from 'vitest';
import { fakeFirestore } from '../../../services/stores/__tests__/fake-firestore.js';
import { buildProvenanceSpan } from '../../domain/provenance.js';
import { toFact } from '../../facts/fact.js';
import { proposeFact, type FactProposal } from '../memory-writer.js';

const T0 = new Date('2026-10-01T12:00:00.000Z');
const V1 = { MEMORY_FACTS: 'on' };
const V2 = { MEMORY_FACTS: 'on', ONTOLOGY_CLAIM_V2: 'on' };
const withDomain = (env: Record<string, string>) => ({ ...env, FACT_DOMAIN: 'on' });

const proposal = (
  attribute: FactProposal['attribute'],
  value: string,
  key: string
): FactProposal => ({
  subjectId: 'self',
  attribute,
  value,
  source: 'after_call',
  provenance: 'user_said',
  sourceKey: key,
  at: T0,
  provenanceSpan: buildProvenanceSpan({
    speaker: 'caller',
    sourceKind: 'voice_turn',
    sessionId: 'sess-rio-1',
    turnId: `turn-${key}`,
    utteredAt: T0.toISOString(),
    charSpan: [0, value.length],
    quote: value,
    kind: 'evidence',
  }),
});

/** Writes one proposal and returns the stored document as Firestore holds it. */
async function stored(
  p: FactProposal,
  env: Record<string, string>
): Promise<Record<string, unknown>> {
  const { db, docs } = fakeFirestore();
  docs.set('bogle_users/u1', { displayName: 'Rio Park' });
  const r = await proposeFact(db, 'u1', p, env);
  if (!r.ok) throw new Error(`refused: ${r.reason}`);
  return docs.get(`bogle_users/u1/facts/${r.fact.id}`) as Record<string, unknown>;
}

describe.each([
  ['v1', V1],
  ['v2', V2],
])('fact domain on %s writes', (_version, env) => {
  it('FACT_DOMAIN off: the stored document has no domain field', async () => {
    const off = await stored(proposal('city', 'Lisbon', 'k1'), env);
    expect('domain' in off).toBe(false);
    const explicitOff = await stored(proposal('city', 'Lisbon', 'k1'), {
      ...env,
      FACT_DOMAIN: 'off',
    });
    expect(explicitOff).toEqual(off);
  });

  it('FACT_DOMAIN on: the new fact carries its domain and still parses', async () => {
    const doc = await stored(proposal('health_note', 'sleeps badly', 'k2'), withDomain(env));
    expect(doc.domain).toBe('health');
    expect(toFact('f1', doc)?.domain).toBe('health');
  });

  it('FACT_DOMAIN on: an unplaced fact fails closed to unclassified', async () => {
    const doc = await stored(proposal('other', 'she finally told him', 'k3'), withDomain(env));
    expect(doc.domain).toBe('unclassified');
  });

  it('FACT_DOMAIN on adds only the domain field', async () => {
    const off = await stored(proposal('city', 'Lisbon', 'k4'), env);
    const on = await stored(proposal('city', 'Lisbon', 'k4'), withDomain(env));
    expect(on).toEqual({ ...off, domain: 'general' });
  });
});
