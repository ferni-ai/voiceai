import { describe, expect, it } from 'vitest';
import { fakeFirestore } from '../../../services/stores/__tests__/fake-firestore.js';
import { buildProvenanceSpan, type ProvenanceSpan } from '../../domain/provenance.js';
import { proposeFact, type FactProposal } from '../../writer/memory-writer.js';
import { FACT_VERSION, toClaim, toFact, type OntologyClaim } from '../fact.js';
import { getCurrentFacts, getFactsAsOf } from '../facts-store.js';

const V2_ON = { MEMORY_FACTS: 'on', ONTOLOGY_CLAIM_V2: 'on' };
const T0 = new Date('2026-10-01T12:00:00.000Z');
const T1 = new Date('2026-10-10T12:00:00.000Z');

const callerSpan = (
  quote: string,
  turnId: string,
  opts: Partial<{
    sessionId: string;
    utteredAt: string;
    charSpan: readonly [number, number];
    sourceKind: ProvenanceSpan['sourceKind'];
  }> = {}
): ProvenanceSpan =>
  buildProvenanceSpan({
    speaker: 'caller',
    sourceKind: opts.sourceKind ?? 'voice_turn',
    sessionId: opts.sessionId ?? 'sess-sam-1',
    turnId,
    utteredAt: opts.utteredAt ?? T0.toISOString(),
    charSpan: opts.charSpan ?? [0, Math.max(1, quote.length)],
    quote,
    kind: 'evidence',
  });

const setup = () => {
  const fake = fakeFirestore();
  fake.docs.set('bogle_users/u1', { displayName: 'Sam Rivera' });
  return {
    ...fake,
    storedFacts: (): Array<{ id: string; data: Record<string, unknown> }> =>
      [...fake.docs.entries()]
        .filter(([k]) => k.startsWith('bogle_users/u1/facts/'))
        .map(([k, v]) => ({
          id: k.split('/').pop() ?? '',
          data: v as Record<string, unknown>,
        })),
  };
};

describe('OntologyClaim v2 schema & v1 -> v2 upcasting', () => {
  const v1Doc = {
    v: 1,
    subjectId: 'person:sam-rivera',
    attribute: 'city',
    value: 'Austin',
    validFrom: null,
    validTo: null,
    learnedAt: T0.toISOString(),
    retiredAt: null,
    supersededBy: null,
    sourceEpisodeId: 'ep-101',
    source: 'after_call',
    provenance: 'user_said',
    confidence: 0.9,
    sensitive: false,
    forgottenAt: null,
    lastConfirmedAt: T0.toISOString(),
  };

  it('upcasts valid v1 user_said docs in both toFact and toClaim honestly as kind=claim', () => {
    const viaFact = toFact('f1', v1Doc);
    const viaClaim = toClaim('f1', v1Doc);
    expect(viaFact).not.toBeNull();
    expect(viaClaim).toEqual(viaFact);
    expect(viaClaim).toMatchObject({
      v: FACT_VERSION,
      id: 'f1',
      subjectId: 'person:sam-rivera',
      attribute: 'city',
      value: 'Austin',
      epistemicState: 'asserted',
      agmLastOp: 'EXP',
      confirmationState: 'not_required',
      retractedByUser: false,
      scope: [],
      supersedesIds: [],
      contradictsIds: [],
      derivedFromIds: [],
      corroborations: [],
    });
    expect(viaClaim?.provenanceSpan).toMatchObject({
      speaker: 'caller',
      sourceKind: 'after_call_summary',
      sessionId: 'ep-101',
      kind: 'claim',
      quoteHash: null,
    });
    expect(viaClaim?.belief).toEqual({
      mean: 0.9,
      variance: 0.04,
      observationCount: 1,
      calibrationBucket: 'direct_single',
    });
  });

  it('upcasts v1 inferred and retired docs to hypothesized and superseded states', () => {
    const inferred = toClaim('f2', { ...v1Doc, provenance: 'inferred', confidence: 0.65 });
    expect(inferred?.epistemicState).toBe('hypothesized');
    expect(inferred?.provenanceSpan.speaker).toBe('system_inference');
    expect(inferred?.belief.variance).toBe(0.09);

    const retired = toClaim('f3', { ...v1Doc, retiredAt: T1.toISOString(), supersededBy: 'f4' });
    expect(retired?.epistemicState).toBe('superseded');
    expect(retired?.agmLastOp).toBe('REV');
  });

  it('rejects malformed v2 shapes (including v1 docs labeled v=2) in both toFact and toClaim', () => {
    expect(toFact('f1', { ...v1Doc, v: 2 })).toBeNull();
    expect(toClaim('f1', { ...v1Doc, v: 2 })).toBeNull();

    const validV2 = toClaim('f1', v1Doc);
    if (!validV2) throw new Error('expected valid upcast');
    const { id: _id, ...stored } = validV2;
    expect(toClaim('f1', stored)).toEqual(validV2);
    expect(toClaim('f1', { ...stored, extra: 1 })).toBeNull();
    expect(toClaim('f1', { ...stored, belief: { ...stored.belief, variance: 2 } })).toBeNull();
    expect(toClaim('f1', { ...stored, epistemicState: 'unknown' })).toBeNull();
    expect(
      toClaim('f1', { ...stored, provenanceSpan: { ...stored.provenanceSpan, charSpan: [5, 2] } })
    ).toBeNull();
  });
});

describe('DoubtMem write-time faithfulness gate', () => {
  it('enforces 100% provenance on a seeded history and rejects ungrounded caller evidence', async () => {
    const { db, storedFacts } = setup();
    const seeded: FactProposal[] = [
      {
        subjectId: 'self',
        attribute: 'city',
        value: 'Austin',
        source: 'after_call',
        provenance: 'user_said',
        sourceKey: 'seed:1',
        at: T0,
        provenanceSpan: callerSpan('I moved to Austin last spring.', 'turn-1'),
      },
      {
        subjectId: 'person:mia',
        attribute: 'relation',
        value: 'sister',
        source: 'after_call',
        provenance: 'user_said',
        sourceKey: 'seed:2',
        at: T0,
        provenanceSpan: callerSpan('My sister Mia is visiting next week.', 'turn-2'),
      },
      {
        subjectId: 'pet:biscuit',
        attribute: 'pet',
        value: 'Biscuit the golden retriever',
        source: 'after_call',
        provenance: 'user_said',
        sourceKey: 'seed:3',
        at: T0,
        provenanceSpan: callerSpan('Biscuit my golden retriever loves the park.', 'turn-3'),
      },
    ];

    const seedResults = await Promise.all(seeded.map((p) => proposeFact(db, 'u1', p, V2_ON)));
    for (const r of seedResults) expect(r.ok).toBe(true);

    const current = await getCurrentFacts(db, 'u1', undefined, undefined, V2_ON);
    expect(current).toHaveLength(3);
    for (const claim of current) {
      expect(claim.v).toBe(FACT_VERSION);
      expect(claim.provenanceSpan.speaker).toBe('caller');
      expect(claim.provenanceSpan.kind).toBe('evidence');
      expect(claim.provenanceSpan.turnId).not.toBeNull();
      expect(claim.provenanceSpan.charSpan).not.toBeNull();
      expect(claim.provenanceSpan.quoteHash).toMatch(/^[a-f0-9]{32}$/);
      expect(claim.provenanceSpan.quotePreview).toBeTruthy();
    }

    const noSpan = await proposeFact(
      db,
      'u1',
      {
        subjectId: 'self',
        attribute: 'employer',
        value: 'Northstar Labs',
        source: 'after_call',
        provenance: 'user_said',
        sourceKey: 'seed:ungrounded-1',
        at: T0,
      },
      V2_ON
    );
    expect(noSpan).toEqual({ ok: false, reason: 'ungrounded' });

    const badInference = await proposeFact(
      db,
      'u1',
      {
        subjectId: 'self',
        attribute: 'employer',
        value: 'Northstar Labs',
        source: 'deep_extraction',
        provenance: 'inferred',
        sourceKey: 'seed:ungrounded-2',
        at: T0,
        provenanceSpan: buildProvenanceSpan({
          speaker: 'system_inference',
          sourceKind: 'consolidation',
          utteredAt: T0.toISOString(),
          kind: 'evidence',
          turnId: 'turn-4',
          quote: 'inferred employer',
        }),
      },
      V2_ON
    );
    expect(badInference).toEqual({ ok: false, reason: 'ungrounded' });

    const badExt = await proposeFact(
      db,
      'u1',
      {
        subjectId: 'self',
        attribute: 'goal',
        value: 'Run half marathon',
        source: 'live_tool',
        provenance: 'inferred',
        sourceKey: 'seed:ext-bad',
        at: T0,
        provenanceSpan: buildProvenanceSpan({
          speaker: 'external_source',
          sourceKind: 'external_port',
          utteredAt: T0.toISOString(),
          kind: 'evidence',
        }),
      },
      V2_ON
    );
    expect(badExt).toEqual({ ok: false, reason: 'ungrounded' });

    const goodExt = await proposeFact(
      db,
      'u1',
      {
        subjectId: 'self',
        attribute: 'goal',
        value: 'Run half marathon',
        source: 'live_tool',
        provenance: 'inferred',
        sourceKey: 'seed:ext-good',
        at: T0,
        provenanceSpan: buildProvenanceSpan({
          speaker: 'external_source',
          sourceKind: 'external_port',
          utteredAt: T0.toISOString(),
          kind: 'evidence',
          externalUri: 'uri:calendar:example.com/evt_42',
        }),
      },
      V2_ON
    );
    expect(goodExt.ok).toBe(true);
    expect(storedFacts()).toHaveLength(4);
  });

  it('refuses persona_canon, speaker=persona, and teammate subjects with zero writes', async () => {
    const { db, storedFacts } = setup();
    const r1 = await proposeFact(
      db,
      'u1',
      {
        subjectId: 'self',
        attribute: 'city',
        value: 'Portland',
        source: 'after_call',
        provenance: 'persona_canon',
        sourceKey: 'p:1',
        at: T0,
        provenanceSpan: callerSpan('I love Portland', 'turn-1'),
      },
      V2_ON
    );
    const r2 = await proposeFact(
      db,
      'u1',
      {
        subjectId: 'self',
        attribute: 'preference',
        value: 'Oolong tea',
        source: 'after_call',
        provenance: 'user_said',
        sourceKey: 'p:2',
        at: T0,
        provenanceSpan: buildProvenanceSpan({
          speaker: 'persona',
          personaId: 'ferni',
          sourceKind: 'voice_turn',
          sessionId: 'sess-sam-1',
          turnId: 'turn-2',
          utteredAt: T0.toISOString(),
          quote: 'I always brew oolong tea.',
          kind: 'evidence',
        }),
      },
      V2_ON
    );
    const r3 = await proposeFact(
      db,
      'u1',
      {
        subjectId: 'person:ferni',
        attribute: 'city',
        value: 'Seattle',
        source: 'after_call',
        provenance: 'user_said',
        sourceKey: 'p:3',
        at: T0,
        provenanceSpan: callerSpan('Ferni lives in Seattle', 'turn-3'),
      },
      V2_ON
    );
    expect(r1).toEqual({ ok: false, reason: 'persona' });
    expect(r2).toEqual({ ok: false, reason: 'persona' });
    expect(r3).toEqual({ ok: false, reason: 'persona' });
    expect(storedFacts()).toHaveLength(0);
  });

  it('quarantines speaker=callee to errand TTL without overwriting or leaking to caller recall', async () => {
    const { db } = setup();
    const active = await proposeFact(
      db,
      'u1',
      {
        subjectId: 'self',
        attribute: 'city',
        value: 'Austin',
        source: 'after_call',
        provenance: 'user_said',
        sourceKey: 'c:caller-city',
        at: T0,
        provenanceSpan: callerSpan('I live in Austin.', 'turn-1'),
      },
      V2_ON
    );
    expect(active.ok).toBe(true);

    const calleeWrite = await proposeFact(
      db,
      'u1',
      {
        subjectId: 'self',
        attribute: 'city',
        value: 'Seattle',
        source: 'live_tool',
        provenance: 'inferred',
        sourceKey: 'c:callee-city',
        at: T0,
        provenanceSpan: buildProvenanceSpan({
          speaker: 'callee',
          sourceKind: 'voice_turn',
          sessionId: 'errand-77',
          turnId: 'callee-turn-3',
          utteredAt: T0.toISOString(),
          quote: 'We have Sam Rivera listed in Seattle.',
          kind: 'evidence',
        }),
      },
      V2_ON
    );
    expect(calleeWrite.ok).toBe(true);
    if (!calleeWrite.ok) throw new Error('expected quarantine');
    expect(calleeWrite.op).toBe('quarantine');
    const qClaim = calleeWrite.fact as OntologyClaim;
    expect(qClaim.epistemicState).toBe('quarantined');
    expect(qClaim.validTo).toBe(new Date(T0.getTime() + 24 * 60 * 60 * 1000).toISOString());
    expect(qClaim.scope).toContain('callee_errand');
    expect(qClaim.scope).toContain('session:errand-77');

    const current = await getCurrentFacts(db, 'u1', 'self', 'city', V2_ON);
    expect(current.map((f) => f.value)).toEqual(['Austin']);
    const asOf = await getFactsAsOf(db, 'u1', 'self', 'city', T0, V2_ON);
    expect(asOf.map((f) => f.value)).toEqual(['Austin']);

    const calleeRetract = await proposeFact(
      db,
      'u1',
      {
        subjectId: 'self',
        attribute: 'city',
        value: 'Austin',
        source: 'live_tool',
        provenance: 'inferred',
        sourceKey: 'c:callee-retract',
        action: 'retract',
        at: T1,
        provenanceSpan: buildProvenanceSpan({
          speaker: 'callee',
          sourceKind: 'voice_turn',
          sessionId: 'errand-77',
          turnId: 'callee-turn-4',
          utteredAt: T1.toISOString(),
          quote: 'Forget Austin.',
          kind: 'evidence',
        }),
      },
      V2_ON
    );
    expect(calleeRetract).toEqual({ ok: false, reason: 'ungrounded' });
  });

  it('enforces R5 confirm-before-store on high-stakes attributes and promotes upon spoken yes', async () => {
    const { db } = setup();
    const unconfirmedPhone = await proposeFact(
      db,
      'u1',
      {
        subjectId: 'person:mia',
        attribute: 'phone',
        value: '555-014-2310',
        source: 'after_call',
        provenance: 'user_said',
        sourceKey: 'r5:phone-1',
        at: T0,
        provenanceSpan: callerSpan('Mia got a new number 555-014-2310.', 'turn-10'),
      },
      V2_ON
    );
    expect(unconfirmedPhone.ok).toBe(true);
    if (!unconfirmedPhone.ok) throw new Error('expected quarantine');
    expect(unconfirmedPhone.op).toBe('quarantine');
    expect((unconfirmedPhone.fact as OntologyClaim).confirmationState).toBe('pending_spoken_yes');

    const unconfirmedEmail = await proposeFact(
      db,
      'u1',
      {
        subjectId: 'person:mia',
        attribute: 'email_present',
        value: 'true',
        source: 'after_call',
        provenance: 'user_said',
        sourceKey: 'r5:email-1',
        at: T0,
        provenanceSpan: callerSpan('Mia has an email on example.com.', 'turn-10b'),
      },
      V2_ON
    );
    expect(unconfirmedEmail.ok && unconfirmedEmail.op).toBe('quarantine');

    const unconfirmedMoney = await proposeFact(
      db,
      'u1',
      {
        subjectId: 'self',
        attribute: 'money_note',
        value: 'Owes $450 on travel card',
        source: 'after_call',
        provenance: 'user_said',
        sourceKey: 'r5:money-1',
        at: T0,
        provenanceSpan: callerSpan('I still owe $450 on my travel card.', 'turn-11'),
      },
      V2_ON
    );
    expect(unconfirmedMoney.ok && unconfirmedMoney.op).toBe('quarantine');

    const unconfirmedCommitment = await proposeFact(
      db,
      'u1',
      {
        subjectId: 'self',
        attribute: 'commitment',
        value: 'Call dentist office for Mia',
        scope: ['on_behalf'],
        source: 'after_call',
        provenance: 'user_said',
        sourceKey: 'r5:commit-1',
        at: T0,
        provenanceSpan: callerSpan('Please call the dentist office for Mia.', 'turn-12'),
      },
      V2_ON
    );
    expect(unconfirmedCommitment.ok && unconfirmedCommitment.op).toBe('quarantine');

    expect(await getCurrentFacts(db, 'u1', undefined, undefined, V2_ON)).toHaveLength(0);

    const nonFinancialNote = await proposeFact(
      db,
      'u1',
      {
        subjectId: 'self',
        attribute: 'money_note',
        value: 'Prefers budgeting on Sundays',
        source: 'after_call',
        provenance: 'user_said',
        sourceKey: 'r5:money-soft',
        at: T0,
        provenanceSpan: callerSpan('I prefer budgeting on Sundays.', 'turn-12b'),
      },
      V2_ON
    );
    expect(nonFinancialNote.ok && nonFinancialNote.op).toBe('add');

    const confirmedPhone = await proposeFact(
      db,
      'u1',
      {
        subjectId: 'person:mia',
        attribute: 'phone',
        value: '+15550142310',
        source: 'live_tool',
        provenance: 'user_said',
        sourceKey: 'r5:phone-confirmed',
        confirmationState: 'confirmed_by_caller',
        at: T1,
        provenanceSpan: callerSpan('Yes, save 555-014-2310 for Mia.', 'turn-13', {
          utteredAt: T1.toISOString(),
        }),
      },
      V2_ON
    );
    expect(confirmedPhone.ok).toBe(true);
    if (!confirmedPhone.ok) throw new Error('expected add');
    expect(confirmedPhone.op).toBe('add');
    const promoted = confirmedPhone.fact as OntologyClaim;
    expect(promoted.epistemicState).toBe('asserted');
    expect(promoted.confirmationState).toBe('confirmed_by_caller');
    expect(promoted.supersedesIds).toContain(unconfirmedPhone.fact.id);

    const activePhones = await getCurrentFacts(db, 'u1', 'person:mia', 'phone', V2_ON);
    expect(activePhones.map((f) => f.value)).toEqual(['+15550142310']);
  });
});
