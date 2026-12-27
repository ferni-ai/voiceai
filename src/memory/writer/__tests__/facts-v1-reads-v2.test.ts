/**
 * FACTS_V1_READS_V2: the one-store backfill writes v2 claims whatever the env, and the v1
 * writer path skipped every one of them as unreadable, so a repeat was stored twice and a
 * new city left the old one current. The real writer over an in-memory Firestore; the
 * v2 claims are written by the writer itself with ONTOLOGY_CLAIM_V2 on, as the backfill
 * does. Every name and value is made up.
 */
import { describe, expect, it } from 'vitest';
// eslint-disable-next-line no-restricted-imports -- the writer tests' shared Firestore double, as in same-person-peers.test.ts
import { fakeFirestore } from '../../../services/stores/__tests__/fake-firestore.js';
import { buildProvenanceSpan } from '../../domain/provenance.js';
import { toClaim, toFactV1 } from '../../facts/fact.js';
import { getCurrentFacts } from '../../facts/facts-store.js';
import { proposeFact, type FactProposal } from '../memory-writer.js';

const BASE = { MEMORY_FACTS: 'on', FACT_ONE_PERSON: 'on' };
const BACKFILL = { ...BASE, ONTOLOGY_CLAIM_V2: 'on' };
const V1_OFF = { ...BASE, ONTOLOGY_CLAIM_V2: 'off', FACTS_V1_READS_V2: 'off' };
const V1_ON = { ...BASE, ONTOLOGY_CLAIM_V2: 'off', FACTS_V1_READS_V2: 'on' };
type Env = Record<string, string>;
type Doc = Record<string, unknown>;

function store() {
  const { db, docs } = fakeFirestore();
  docs.set('bogle_users/u1', { displayName: 'Sam Rivera' });
  let day = 0;
  const propose = async (
    env: Env,
    attribute: FactProposal['attribute'],
    value: string,
    more: Partial<FactProposal> = {}
  ) => {
    day += 1;
    const at = new Date(Date.UTC(2026, 10, day));
    return proposeFact(
      db,
      'u1',
      {
        subjectId: 'self',
        attribute,
        value,
        source: 'dynamic_facts',
        provenance: 'inferred',
        sourceKey: `df-${day}`,
        at,
        provenanceSpan: buildProvenanceSpan({
          speaker: 'caller',
          sourceKind: 'voice_turn',
          sessionId: `call-${day}`,
          turnId: 't1',
          utteredAt: at.toISOString(),
          quote: `made up: ${value}`,
          kind: 'evidence',
        }),
        ...more,
      },
      env
    );
  };
  /** What the backfill leaves: a v2 claim tracing back to a legacy dynamic_facts doc. */
  const backfilled = async (attribute: FactProposal['attribute'], value: string) => {
    const r = await propose(BACKFILL, attribute, value, {
      sourceRefs: [`dynamic_facts:df${day + 1}`],
    });
    if (!r.ok) throw new Error(r.reason);
    return r.fact.id;
  };
  const fact = (id: string): Doc => docs.get(`bogle_users/u1/facts/${id}`) as Doc;
  const factIds = () =>
    [...docs.keys()].filter((k) => k.startsWith('bogle_users/u1/facts/')).map((k) => k.slice(21));
  const current = async (attribute: FactProposal['attribute']) =>
    (await getCurrentFacts(db, 'u1', undefined, attribute, BASE)).map((f) => f.value).sort();
  return { propose, backfilled, fact, factIds, current, docs };
}

describe('the backfill fixture matches what prod skips', () => {
  it('is a valid v2 claim that the strict v1 parser rejects', async () => {
    const s = store();
    const id = await s.backfilled('city', 'Lisbon');
    const doc = s.fact(id);
    expect(doc.v).toBe(2);
    expect(doc.sourceRefs).toEqual(['dynamic_facts:df1']);
    expect(toClaim(id, doc)).not.toBeNull();
    expect(toFactV1(id, doc)).toBeNull();
  });
});

describe('FACTS_V1_READS_V2 off: v1 behaviour unchanged', () => {
  it('a new city leaves the backfilled city current too (the bug, kept while off)', async () => {
    const s = store();
    const old = await s.backfilled('city', 'Lisbon');
    const before = structuredClone(s.fact(old));
    const r = await s.propose(V1_OFF, 'city', 'Porto');
    expect(r.ok && r.op).toBe('add');
    expect(s.fact(old)).toEqual(before);
    expect(await s.current('city')).toEqual(['Lisbon', 'Porto']);
  });

  it('a repeat of a backfilled value is stored a second time', async () => {
    const s = store();
    await s.backfilled('preference', 'green tea');
    const r = await s.propose(V1_OFF, 'preference', 'Green tea');
    expect(r.ok && r.op).toBe('add');
    expect(s.factIds()).toHaveLength(2);
  });
});

describe('FACTS_V1_READS_V2 on', () => {
  it('a repeat of a backfilled value is a NOOP that keeps the claim v2', async () => {
    const s = store();
    const id = await s.backfilled('preference', 'green tea');
    const before = structuredClone(s.fact(id));
    const r = await s.propose(V1_ON, 'preference', 'Green tea');
    expect(r.ok && r.op).toBe('noop');
    expect(s.factIds()).toEqual([id]);
    const after = s.fact(id);
    expect(after.lastConfirmedAt).not.toBe(before.lastConfirmedAt);
    expect({ ...after, lastConfirmedAt: before.lastConfirmedAt }).toEqual(before);
  });

  it('a new city retires the backfilled one, written back as v2 with its sourceRefs', async () => {
    const s = store();
    const old = await s.backfilled('city', 'Lisbon');
    const before = structuredClone(s.fact(old));
    const r = await s.propose(V1_ON, 'city', 'Porto');
    expect(r.ok && r.op).toBe('update');
    const retired = s.fact(old);
    expect(retired).toMatchObject({
      v: 2,
      sourceRefs: before.sourceRefs,
      provenanceSpan: before.provenanceSpan,
      belief: before.belief,
      epistemicState: 'superseded',
      agmLastOp: 'REV',
      supersededBy: r.ok ? r.fact.id : 'none',
    });
    expect(retired.retiredAt).not.toBeNull();
    expect(retired.validTo).not.toBeNull();
    expect(toClaim(old, retired)).not.toBeNull();
    expect(await s.current('city')).toEqual(['Porto']);
  });

  it('a claim ended by its v2 state alone is not current to v1', async () => {
    const s = store();
    const id = await s.backfilled('preference', 'green tea');
    s.docs.set(`bogle_users/u1/facts/${id}`, { ...s.fact(id), epistemicState: 'retracted' });
    const retracted = structuredClone(s.fact(id));
    const r = await s.propose(V1_ON, 'preference', 'green tea');
    expect(r.ok && r.op).toBe('add');
    expect(s.fact(id)).toEqual(retracted);
  });

  it('the same source item stored as v2 is a duplicate NOOP, not unreadable', async () => {
    const s = store();
    const r1 = await s.propose(BACKFILL, 'goal', 'run a marathon', { sourceKey: 'df-same' });
    if (!r1.ok) throw new Error(r1.reason);
    const before = structuredClone(s.fact(r1.fact.id));
    const off = await s.propose(V1_OFF, 'goal', 'run a marathon', { sourceKey: 'df-same' });
    expect(off).toEqual({ ok: false, reason: 'unreadable' });
    const on = await s.propose(V1_ON, 'goal', 'run a marathon', { sourceKey: 'df-same' });
    expect(on).toMatchObject({ ok: true, op: 'noop', duplicate: true });
    expect(s.fact(r1.fact.id)).toEqual(before);
  });
});

describe('FACTS_V1_READS_V2 on: claims the v1 path must not touch', () => {
  const FORGOTTEN_AT = '2026-11-20T12:00:00.000Z';

  it.each([
    ['a repeat', 'Lisbon'],
    ['a new value', 'Porto'],
  ])('a forgotten v2 claim stays byte-identical on %s', async (_case, value) => {
    const s = store();
    const id = await s.backfilled('city', 'Lisbon');
    s.docs.set(`bogle_users/u1/facts/${id}`, { ...s.fact(id), forgottenAt: FORGOTTEN_AT });
    const forgotten = structuredClone(s.fact(id));
    const r = await s.propose(V1_ON, 'city', value);
    expect(r.ok).toBe(true);
    expect(s.fact(id)).toEqual(forgotten);
  });

  it.each(['quarantined', 'superseded', 'retracted'])(
    'a %s v2 claim with no end date stays byte-identical on a new value',
    async (state) => {
      const s = store();
      const id = await s.backfilled('city', 'Lisbon');
      s.docs.set(`bogle_users/u1/facts/${id}`, { ...s.fact(id), epistemicState: state });
      const ended = structuredClone(s.fact(id));
      const r = await s.propose(V1_ON, 'city', 'Porto');
      expect(r.ok && r.op).toBe('add');
      expect(s.fact(id)).toEqual(ended);
    }
  );

  it('an account being erased gets erased and no document changes', async () => {
    const s = store();
    const id = await s.backfilled('city', 'Lisbon');
    s.docs.set('bogle_users/u1', { displayName: 'Sam Rivera', erasing: true });
    const before = structuredClone(s.fact(id));
    const r = await s.propose(V1_ON, 'city', 'Porto');
    expect(r).toEqual({ ok: false, reason: 'erased' });
    expect(s.factIds()).toEqual([id]);
    expect(s.fact(id)).toEqual(before);
  });
});
