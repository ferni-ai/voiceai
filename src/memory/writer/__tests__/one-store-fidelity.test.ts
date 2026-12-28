/**
 * ONE_STORE_FIDELITY (#3682): the one fact store keeps what dynamic_facts knew.
 * - a caller_asserted / user-correction fact is stored as the caller's own words (user_said,
 *   grounded caller evidence) and recalled with inTheirWords ("you said");
 * - an event is kept as event_state and recalled as an event, not dropped;
 * - a fact the caller asked Ferni to remember is copied to the one store too.
 * With the flag off every path is main as is.
 *
 * Fictional fixtures only: Dana, Fernmere, Biscuit.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CALLER_ASSERTED, USER_CORRECTION } from '../../domain/fact-source.js';
import { initialBelief } from '../../domain/belief.js';
import { buildProvenanceSpan, evaluateWriteFaithfulness } from '../../domain/provenance.js';
import { FACT_VERSION, toClaim } from '../../facts/fact.js';
import { computeAgmAssert } from '../agm-reconciler.js';
import { readCanonicalRecallFacts } from '../../recall/one-store-reader.js';
import { dualWriteFacts, mapDynamicFact, type MappedFact } from '../facts-dual-write.js';
import {
  rememberToRecall,
  type FactDocWrite,
  type RememberedFactStore,
} from '../../dynamic/remembered-facts.js';
import { useSecretModel } from '../../secret-check.js';

const ON = { ONE_STORE_FIDELITY: 'on' };
const OFF = {};
const AT = '2024-12-20T18:00:00.000Z';
const DANA = 'my sister Dana is moving to Fernmere in June';

const remembered = (source: string): Record<string, unknown> => ({
  extractedAt: AT,
  sessionId: 'call-1',
  source,
  entityName: 'user',
  factType: 'attribute',
  key: 'asked_to_remember',
  value: DANA,
  confidence: 1,
});

const extractedEvent: Record<string, unknown> = {
  extractedAt: AT,
  sessionId: 'call-2',
  source: 'deep_extraction',
  entityName: 'user',
  factType: 'event',
  key: 'race',
  value: 'ran a 10k with Biscuit on Saturday',
  confidence: 0.8,
};

function proposalOf(m: MappedFact) {
  if (m.op === 'noop') throw new Error(`noop: ${m.reason}`);
  return m.proposal;
}

describe('mapDynamicFact under ONE_STORE_FIDELITY', () => {
  it.each([CALLER_ASSERTED, USER_CORRECTION])("stores %s as the caller's own words", (source) => {
    const p = proposalOf(mapDynamicFact(remembered(source), 'call-1', 'f1', undefined, ON));
    expect(p.provenance).toBe('user_said');
    expect(p.provenanceSpan?.speaker).toBe('caller');
    expect(p.provenanceSpan?.kind).toBe('evidence');
    // The writer's faithfulness gate accepts it as grounded caller evidence
    const gate = evaluateWriteFaithfulness({
      span: p.provenanceSpan!,
      legacyProvenance: p.provenance,
      attribute: p.attribute,
      value: p.value,
      scope: [],
      confirmationState: 'not_required',
      nowIso: AT,
    });
    expect(gate.decision).toBe('allow');
  });

  it('keeps an extracted fact as inferred, flag on or off', () => {
    const doc = { ...remembered('deep_extraction') };
    expect(proposalOf(mapDynamicFact(doc, 'call-1', 'f1', undefined, ON)).provenance).toBe('inferred'); // prettier-ignore
    expect(proposalOf(mapDynamicFact(doc, 'call-1', 'f1', undefined, OFF)).provenance).toBe('inferred'); // prettier-ignore
  });

  it('flag off: caller_asserted is stored as inferred, as on main', () => {
    const p = proposalOf(mapDynamicFact(remembered(CALLER_ASSERTED), 'call-1', 'f1', undefined, OFF)); // prettier-ignore
    expect(p.provenance).toBe('inferred');
    expect(p.provenanceSpan).toBeUndefined();
  });

  it('keeps an event as event_state with its key; off drops it as on main', () => {
    const p = proposalOf(mapDynamicFact(extractedEvent, 'call-2', 'e1', undefined, ON));
    expect(p.attribute).toBe('event_state');
    expect(p.value).toBe('race: ran a 10k with Biscuit on Saturday');
    expect(mapDynamicFact(extractedEvent, 'call-2', 'e1', undefined, OFF)).toEqual({
      op: 'noop',
      reason: 'event',
    });
  });
});

/** A stored v2 claim, as proposeFact writes the mapped proposal with ONTOLOGY_CLAIM_V2 on. */
function storedFrom(id: string, m: MappedFact) {
  const p = proposalOf(m);
  const speaker = p.provenance === 'user_said' ? 'caller' : 'system_inference';
  const span =
    p.provenanceSpan ??
    buildProvenanceSpan({ speaker, sourceKind: 'backfill', utteredAt: AT, kind: 'claim' });
  return {
    id,
    data: {
      v: FACT_VERSION,
      subjectId: p.subjectId,
      attribute: p.attribute,
      value: p.value,
      validFrom: null,
      validTo: null,
      learnedAt: AT,
      retiredAt: null,
      supersededBy: null,
      sourceEpisodeId: p.sourceEpisodeId ?? null,
      source: p.source,
      provenance: p.provenance,
      confidence: p.confidence ?? 0.8,
      sensitive: false,
      forgottenAt: null,
      lastConfirmedAt: AT,
      provenanceSpan: span,
      corroborations: [],
      belief: initialBelief({ kind: span.kind, speaker: span.speaker, confidence: 0.8 }),
      epistemicState: 'asserted',
      agmLastOp: 'EXP',
      scope: [],
      supersedesIds: [],
      contradictsIds: [],
      derivedFromIds: [],
      confirmationState: 'not_required',
      retractedByUser: false,
      sourceRefs: p.sourceRefs ?? [],
    },
  };
}

describe('one-store reader under ONE_STORE_FIDELITY', () => {
  const said = storedFrom('fact_said', mapDynamicFact(remembered(CALLER_ASSERTED), 'call-1', 'f1', undefined, ON)); // prettier-ignore
  const event = storedFrom('fact_event', mapDynamicFact(extractedEvent, 'call-2', 'e1', undefined, ON)); // prettier-ignore

  it('recalls user_said as "you said" and an event as an event', () => {
    const { facts } = readCanonicalRecallFacts([said, event], [], { env: ON, nowMs: Date.parse(AT) }); // prettier-ignore
    const saidFact = facts.find((f) => f.value.includes('Dana'));
    const eventFact = facts.find((f) => f.key === 'race');
    expect(saidFact?.inTheirWords).toBe(true);
    expect(eventFact).toMatchObject({ factType: 'event', value: 'ran a 10k with Biscuit on Saturday' }); // prettier-ignore
  });

  it('flag off: no "you said", no event type, as on main', () => {
    const { facts } = readCanonicalRecallFacts([said, event], [], { env: OFF, nowMs: Date.parse(AT) }); // prettier-ignore
    expect(facts.some((f) => f.inTheirWords)).toBe(false);
    expect(facts.some((f) => f.factType === 'event')).toBe(false);
  });
});

describe('remembered facts reach the one store', () => {
  beforeEach(() => useSecretModel(async () => '{"secret":false}'));
  afterEach(() => useSecretModel(null));

  function memoryStore() {
    const facts = new Map<string, Record<string, unknown>>();
    const store: RememberedFactStore = {
      create: async (_u: string, docs: FactDocWrite[]) => {
        let made = 0;
        for (const d of docs) if (!facts.has(d.id) && facts.set(d.id, d.data)) made++;
        return made;
      },
      getDb: () => null,
    };
    return store;
  }

  it('copies a newly kept fact, as user_said, with the flag on', async () => {
    const dualWrite = vi.fn(async () => null);
    const env = { REMEMBER_TO_RECALL: 'on', ...ON };
    expect(await rememberToRecall('u-member', { fact: DANA }, { store: memoryStore(), env, dualWrite })).toBe(true); // prettier-ignore
    expect(dualWrite).toHaveBeenCalledTimes(1);
    const [, extractor, map] = dualWrite.mock.calls[0] as unknown as [string, string, () => MappedFact[]]; // prettier-ignore
    expect(extractor).toBe('dynamic_facts');
    expect(proposalOf(map()[0]).provenance).toBe('user_said');
  });

  it('flag off: no copy, as on main', async () => {
    const dualWrite = vi.fn(async () => null);
    const env = { REMEMBER_TO_RECALL: 'on' };
    expect(await rememberToRecall('u-member', { fact: DANA }, { store: memoryStore(), env, dualWrite })).toBe(true); // prettier-ignore
    expect(dualWrite).not.toHaveBeenCalled();
  });
});

describe('dual-write writes v2 claims under ONE_STORE_FIDELITY', () => {
  const run = async (env: Record<string, string>) => {
    const propose = vi.fn(
      async (_db: unknown, _uid: string, _p: unknown, _env: Record<string, string>) => ({
        ok: false as const,
        reason: 'invalid' as const,
      })
    );
    await dualWriteFacts(
      'u-member',
      'dynamic_facts',
      () => [mapDynamicFact(remembered(CALLER_ASSERTED), 'call-1', 'f1', undefined, env)],
      { getDb: () => ({}) as never, env, propose: propose as never }
    );
    return propose.mock.calls[0]?.[3];
  };

  it('proposes with ONTOLOGY_CLAIM_V2 on, so sourceRefs and spans are kept', async () => {
    const writeEnv = await run({ FACTS_DUAL_WRITE: 'on', MEMORY_FACTS: 'on', ...ON });
    expect(writeEnv).toEqual({ MEMORY_FACTS: 'on', ONTOLOGY_CLAIM_V2: 'on' });
  });

  it('flag off: v1 as on main', async () => {
    const writeEnv = await run({ FACTS_DUAL_WRITE: 'on', MEMORY_FACTS: 'on' });
    expect(writeEnv).toEqual({ MEMORY_FACTS: 'on' });
  });
});

describe('a late older value never retires a newer one (backfill order)', () => {
  afterEach(() => vi.unstubAllEnvs());

  const newer = toClaim(
    'city_newer',
    storedFrom(
      'city_newer',
      mapDynamicFact(
        { ...extractedEvent, factType: 'attribute', key: 'city', value: 'Fernmere' },
        'call-9',
        'c9',
        undefined,
        OFF
      )
    ).data
  )!;
  // As dual-write stored it before this change: no validFrom, learned Dec 17
  const current = { ...newer, attribute: 'city' as const, learnedAt: '2024-06-09T10:00:00.000Z' };

  const arrive = (env: Record<string, string>) => {
    const doc = { ...extractedEvent, factType: 'attribute', key: 'city', value: 'Coppervale', extractedAt: '2024-03-02T10:00:00.000Z' }; // prettier-ignore
    const p = proposalOf(mapDynamicFact(doc, 'call-1', 'c1', undefined, env));
    const span = buildProvenanceSpan({ speaker: 'system_inference', sourceKind: 'backfill', utteredAt: AT, kind: 'claim' }); // prettier-ignore
    return computeAgmAssert({
      id: 'city_older',
      subjectId: p.subjectId,
      attribute: p.attribute,
      value: p.value,
      validFrom: p.validFrom ?? null,
      source: p.source,
      sourceEpisodeId: null,
      sensitive: false,
      scope: [],
      derivedFromIds: [],
      span,
      gate: { decision: 'allow', confirmationState: 'not_required' },
      now: AT,
      peers: [current],
    });
  };

  it('stores the Nov 10 city as history and keeps Dec 17 current', () => {
    vi.stubEnv('ONE_STORE_FIDELITY', 'on');
    const t = arrive(ON);
    expect(t.op).toBe('history');
    expect(t.writes.some((w) => w.id === current.id)).toBe(false);
    expect(t.fact).toMatchObject({ epistemicState: 'superseded', supersededBy: current.id });
  });

  it('flag off: the late value retires the newer one, as on main', () => {
    const t = arrive(OFF);
    expect(t.op).not.toBe('history');
    expect(t.writes.find((w) => w.id === current.id)?.retiredAt).toBe(AT);
  });
});

describe("the caller's own words upgrade a value held as inferred (verifier F1)", () => {
  afterEach(() => vi.unstubAllEnvs());

  const held = toClaim(
    'dana_city',
    storedFrom('dana_city', mapDynamicFact(remembered('deep_extraction'), 'call-1', 'c1', undefined, OFF)).data // prettier-ignore
  )!;

  const repeat = (env: Record<string, string>) => {
    const p = proposalOf(
      mapDynamicFact(remembered(CALLER_ASSERTED), 'call-2', 'c2', undefined, env)
    );
    const span =
      p.provenanceSpan ??
      buildProvenanceSpan({ speaker: 'system_inference', sourceKind: 'backfill', utteredAt: AT, kind: 'claim' }); // prettier-ignore
    return computeAgmAssert({
      id: 'dana_city_2',
      subjectId: p.subjectId,
      attribute: p.attribute,
      value: p.value,
      validFrom: p.validFrom ?? null,
      source: p.source,
      sourceEpisodeId: null,
      sensitive: false,
      scope: [],
      derivedFromIds: [],
      span,
      gate: { decision: 'allow', confirmationState: 'not_required' },
      now: AT,
      peers: [held],
    });
  };

  it('stores the held claim as user_said, grounded in the caller span', () => {
    vi.stubEnv('ONE_STORE_FIDELITY', 'on');
    expect(held.provenance).toBe('inferred');
    const t = repeat(ON);
    expect(t.agmOp).toBe('DUP');
    expect(t.fact).toMatchObject({ id: held.id, provenance: 'user_said' });
    expect(t.fact.provenanceSpan.speaker).toBe('caller');
  });

  it('flag off in the writer: the caller span alone keeps it inferred, as on main', () => {
    const t = repeat(ON);
    expect(t.agmOp).toBe('DUP');
    expect(t.fact.provenance).toBe('inferred');
  });
});
