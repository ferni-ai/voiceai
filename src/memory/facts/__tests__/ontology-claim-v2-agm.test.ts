import { describe, expect, it } from 'vitest';
import { fakeFirestore } from '../../../services/stores/__tests__/fake-firestore.js';
import { buildProvenanceSpan, type ProvenanceSpan } from '../../domain/provenance.js';
import { proposeFact } from '../../writer/memory-writer.js';
import { type OntologyClaim } from '../fact.js';
import { getCurrentFacts, getFactsAsOf, listFactHistory } from '../facts-store.js';

const V2_ON = { MEMORY_FACTS: 'on', ONTOLOGY_CLAIM_V2: 'on' };
const T0 = new Date('2026-10-01T12:00:00.000Z');
const T1 = new Date('2026-10-10T12:00:00.000Z');
const T2 = new Date('2026-10-20T12:00:00.000Z');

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
  return fake;
};

describe('Formal AGM reconciler (EXP / DUP / REV / contested / lateInsert / CON non-Recovery)', () => {
  it('executes EXP -> DUP (shrinks variance, corroborates) -> REV (supersedes with lineage)', async () => {
    const { db } = setup();
    const exp = await proposeFact(
      db,
      'u1',
      {
        subjectId: 'self',
        attribute: 'city',
        value: 'Austin',
        validFrom: T0.toISOString(),
        source: 'after_call',
        provenance: 'user_said',
        sourceKey: 'agm:1',
        at: T0,
        provenanceSpan: callerSpan('I live in Austin.', 'turn-1'),
      },
      V2_ON
    );
    if (!exp.ok) throw new Error('expected EXP');
    expect(exp.op).toBe('add');
    const c1 = exp.fact as OntologyClaim;
    expect(c1.epistemicState).toBe('asserted');
    expect(c1.belief.observationCount).toBe(1);
    const v1 = c1.belief.variance;

    const dup = await proposeFact(
      db,
      'u1',
      {
        subjectId: 'self',
        attribute: 'city',
        value: 'austin',
        source: 'after_call',
        provenance: 'user_said',
        sourceKey: 'agm:2',
        at: T1,
        provenanceSpan: callerSpan('Still loving Austin.', 'turn-2', {
          utteredAt: T1.toISOString(),
        }),
      },
      V2_ON
    );
    if (!dup.ok) throw new Error('expected DUP');
    expect(dup.op).toBe('noop');
    const c2 = dup.fact as OntologyClaim;
    expect(c2.epistemicState).toBe('corroborated');
    expect(c2.belief.observationCount).toBe(2);
    expect(c2.belief.variance).toBeLessThan(v1);
    expect(c2.corroborations).toHaveLength(1);

    const rev = await proposeFact(
      db,
      'u1',
      {
        subjectId: 'self',
        attribute: 'city',
        value: 'Denver',
        validFrom: T2.toISOString(),
        source: 'after_call',
        provenance: 'user_said',
        sourceKey: 'agm:3',
        at: T2,
        provenanceSpan: callerSpan('I just relocated to Denver.', 'turn-3', {
          utteredAt: T2.toISOString(),
        }),
      },
      V2_ON
    );
    if (!rev.ok) throw new Error('expected REV');
    expect(rev.op).toBe('update');
    const c3 = rev.fact as OntologyClaim;
    expect(c3.agmLastOp).toBe('REV');
    expect(c3.supersedesIds).toEqual([c1.id]);

    const history = await listFactHistory(db, 'u1', 'self', 'city', V2_ON);
    expect(history).toHaveLength(2);
    expect(history[0].epistemicState).toBe('superseded');
    expect(history[0].supersededBy).toBe(c3.id);
    expect(history[1].value).toBe('Denver');
  });

  it('preserves lateInsert historical window semantics in v2', async () => {
    const { db } = setup();
    await proposeFact(
      db,
      'u1',
      {
        subjectId: 'self',
        attribute: 'city',
        value: 'Denver',
        validFrom: T2.toISOString(),
        source: 'after_call',
        provenance: 'user_said',
        sourceKey: 'late:new',
        at: T2,
        provenanceSpan: callerSpan('Moved to Denver in Oct.', 'turn-1', {
          utteredAt: T2.toISOString(),
        }),
      },
      V2_ON
    );

    const late = await proposeFact(
      db,
      'u1',
      {
        subjectId: 'self',
        attribute: 'city',
        value: 'Austin',
        validFrom: T0.toISOString(),
        source: 'after_call',
        provenance: 'user_said',
        sourceKey: 'late:old',
        at: T2,
        provenanceSpan: callerSpan('Back on Oct 1 I was in Austin.', 'turn-2', {
          utteredAt: T2.toISOString(),
        }),
      },
      V2_ON
    );
    expect(late.ok && late.op).toBe('history');
    if (late.ok) {
      const h = late.fact as OntologyClaim;
      expect(h.epistemicState).toBe('superseded');
      expect(h.validTo).toBe(T2.toISOString());
    }
    const current = await getCurrentFacts(db, 'u1', 'self', 'city', V2_ON);
    expect(current.map((f) => f.value)).toEqual(['Denver']);
    const earlier = await getFactsAsOf(db, 'u1', 'self', 'city', T1, V2_ON);
    expect(earlier.map((f) => f.value)).toEqual(['Austin']);
  });

  it('marks high-confidence conflicts as contested with bidirectional contradictsIds instead of overwriting', async () => {
    const { db } = setup();
    const first = await proposeFact(
      db,
      'u1',
      {
        subjectId: 'person:mia',
        attribute: 'birthday',
        value: '1994-06-15',
        source: 'after_call',
        provenance: 'user_said',
        sourceKey: 'contest:1',
        at: T0,
        provenanceSpan: callerSpan('Mia was born June 15, 1994.', 'turn-1'),
      },
      V2_ON
    );
    if (!first.ok) throw new Error('expected add');
    const priorVariance = (first.fact as OntologyClaim).belief.variance;

    const second = await proposeFact(
      db,
      'u1',
      {
        subjectId: 'person:mia',
        attribute: 'birthday',
        value: '1994-06-18',
        source: 'after_call',
        provenance: 'user_said',
        sourceKey: 'contest:2',
        at: T1,
        provenanceSpan: callerSpan('Wait, Mia was born June 18, 1994.', 'turn-2', {
          utteredAt: T1.toISOString(),
        }),
      },
      V2_ON
    );
    if (!second.ok) throw new Error('expected contest');
    expect(second.op).toBe('contest');
    const c2 = second.fact as OntologyClaim;
    expect(c2.epistemicState).toBe('contested');
    expect(c2.contradictsIds).toEqual([first.fact.id]);

    const current = await getCurrentFacts(db, 'u1', 'person:mia', 'birthday', V2_ON);
    expect(current).toHaveLength(2);
    const updatedFirst = current.find((c) => c.id === first.fact.id);
    if (!updatedFirst) throw new Error('expected first claim to remain active');
    expect(updatedFirst.epistemicState).toBe('contested');
    expect(updatedFirst.contradictsIds).toContain(c2.id);
    expect(updatedFirst.belief.variance).toBeGreaterThan(priorVariance);

    // Lower-confidence inferred claim conflicting with direct caller claim also enters contested
    await proposeFact(
      db,
      'u1',
      {
        subjectId: 'self',
        attribute: 'employer',
        value: 'Northstar Labs',
        source: 'after_call',
        provenance: 'user_said',
        sourceKey: 'contest:emp-1',
        at: T0,
        provenanceSpan: callerSpan('I work at Northstar Labs.', 'turn-5'),
      },
      V2_ON
    );
    const inferredConflict = await proposeFact(
      db,
      'u1',
      {
        subjectId: 'self',
        attribute: 'employer',
        value: 'Redwood Co',
        source: 'deep_extraction',
        provenance: 'inferred',
        sourceKey: 'contest:emp-2',
        at: T1,
        provenanceSpan: buildProvenanceSpan({
          speaker: 'system_inference',
          sourceKind: 'consolidation',
          sessionId: 'sess-sam-1',
          utteredAt: T1.toISOString(),
          kind: 'claim',
        }),
      },
      V2_ON
    );
    expect(inferredConflict.ok && inferredConflict.op).toBe('contest');

    // Explicit app_correction supersedes contested claims cleanly
    const distinctFix = await proposeFact(
      db,
      'u1',
      {
        subjectId: 'person:mia',
        attribute: 'birthday',
        value: '1994-06-16',
        source: 'manual',
        provenance: 'user_said',
        sourceKey: 'contest:app-fix',
        at: T2,
        provenanceSpan: callerSpan('Corrected to June 16, 1994', 'app-2', {
          sourceKind: 'app_correction',
          utteredAt: T2.toISOString(),
        }),
      },
      V2_ON
    );
    expect(distinctFix.ok && distinctFix.op).toBe('update');
    const afterFix = await getCurrentFacts(db, 'u1', 'person:mia', 'birthday', V2_ON);
    expect(afterFix.map((f) => f.value)).toEqual(['1994-06-16']);
  });

  it('contracts transitive derivedFromIds dependents on AGM CON and violates AGM Recovery on re-assertion', async () => {
    const { db } = setup();
    const claimA = await proposeFact(
      db,
      'u1',
      {
        subjectId: 'self',
        attribute: 'employer',
        value: 'Northstar Labs',
        source: 'after_call',
        provenance: 'user_said',
        sourceKey: 'con:A',
        at: T0,
        provenanceSpan: callerSpan('I work at Northstar Labs.', 'turn-1'),
      },
      V2_ON
    );
    if (!claimA.ok) throw new Error('expected A');

    const claimB = await proposeFact(
      db,
      'u1',
      {
        subjectId: 'self',
        attribute: 'city',
        value: 'Denver',
        derivedFromIds: [claimA.fact.id],
        source: 'deep_extraction',
        provenance: 'inferred',
        sourceKey: 'con:B',
        at: T0,
        provenanceSpan: buildProvenanceSpan({
          speaker: 'system_inference',
          sourceKind: 'consolidation',
          sessionId: 'sess-sam-1',
          utteredAt: T0.toISOString(),
          kind: 'claim',
        }),
      },
      V2_ON
    );
    if (!claimB.ok) throw new Error('expected B');

    const claimC = await proposeFact(
      db,
      'u1',
      {
        subjectId: 'self',
        attribute: 'habit',
        value: 'Takes commuter rail to downtown office',
        derivedFromIds: [claimB.fact.id],
        source: 'deep_extraction',
        provenance: 'inferred',
        sourceKey: 'con:C',
        at: T0,
        provenanceSpan: buildProvenanceSpan({
          speaker: 'system_inference',
          sourceKind: 'consolidation',
          sessionId: 'sess-sam-1',
          utteredAt: T0.toISOString(),
          kind: 'claim',
        }),
      },
      V2_ON
    );
    if (!claimC.ok) throw new Error('expected C');

    const retracted = await proposeFact(
      db,
      'u1',
      {
        subjectId: 'self',
        attribute: 'employer',
        value: 'Northstar Labs',
        action: 'retract',
        source: 'after_call',
        provenance: 'user_said',
        sourceKey: 'con:retract-A',
        at: T1,
        provenanceSpan: callerSpan('Actually I never worked at Northstar Labs.', 'turn-9', {
          utteredAt: T1.toISOString(),
        }),
      },
      V2_ON
    );
    expect(retracted.ok).toBe(true);
    if (!retracted.ok) throw new Error('expected retract');
    expect(retracted.op).toBe('retract');
    if ('contractedIds' in retracted) {
      expect(new Set(retracted.contractedIds)).toEqual(
        new Set([claimA.fact.id, claimB.fact.id, claimC.fact.id])
      );
    }
    expect((retracted.fact as OntologyClaim).retractedByUser).toBe(true);
    expect(await getCurrentFacts(db, 'u1', undefined, undefined, V2_ON)).toHaveLength(0);

    // Non-Recovery proof: re-asserting A creates a fresh claim ID and NEVER restores B or C
    const reasserted = await proposeFact(
      db,
      'u1',
      {
        subjectId: 'self',
        attribute: 'employer',
        value: 'Northstar Labs',
        source: 'after_call',
        provenance: 'user_said',
        sourceKey: 'con:A-reassert',
        at: T2,
        provenanceSpan: callerSpan('I started at Northstar Labs today.', 'turn-20', {
          utteredAt: T2.toISOString(),
        }),
      },
      V2_ON
    );
    expect(reasserted.ok && reasserted.op).toBe('add');
    if (reasserted.ok) expect(reasserted.fact.id).not.toBe(claimA.fact.id);

    const afterReassert = await getCurrentFacts(db, 'u1', undefined, undefined, V2_ON);
    expect(afterReassert).toHaveLength(1);
    expect(afterReassert[0].attribute).toBe('employer');
    expect(afterReassert[0].value).toBe('Northstar Labs');

    const cityHistory = await listFactHistory(db, 'u1', 'self', 'city', V2_ON);
    expect(cityHistory[0].epistemicState).toBe('retracted');
    const habitHistory = await listFactHistory(db, 'u1', 'self', 'habit', V2_ON);
    expect(habitHistory[0].epistemicState).toBe('retracted');
  });
});
