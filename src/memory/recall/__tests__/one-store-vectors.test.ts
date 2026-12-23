/**
 * Semantic recall over the one fact store (MEMORY_ONE_STORE=on): a vector found on a
 * dynamic_facts document is answered with what the one store holds for it now.
 *
 * Fictional fixtures only: Coppervale, Fernmere, Biscuit.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FACT_VERSION } from '../../facts/fact.js';
import { buildProvenanceSpan } from '../../domain/provenance.js';
import { initialBelief } from '../../domain/belief.js';
import { FACT_DOC_ID } from '../one-store-vectors.js';
import { loadRecallSnapshot, storedTopic } from '../session-recall.js';
import {
  createStoredVectors,
  EMBEDDING_TASK,
  FACT_VECTOR_DIMENSION,
  factItems,
  type VectorRecallStore,
} from '../stored-fact-vectors.js';

const MODEL = 'test-embedding-model';
const V = Array.from({ length: FACT_VECTOR_DIMENSION }, (_, i) => (i % 3) / 10);
const AT = '2024-12-01T10:00:00.000Z';

const oldDoc = (id: string, key: string, value: string, extra: Record<string, unknown> = {}) => ({
  [FACT_DOC_ID]: id,
  entityName: 'user',
  key,
  value,
  confidence: 0.9,
  extractedAt: AT,
  embedding: V,
  embeddingModel: MODEL,
  embeddingTask: EMBEDDING_TASK,
  ...extra,
});

const span = buildProvenanceSpan({
  speaker: 'system_inference',
  sourceKind: 'backfill',
  utteredAt: AT,
  kind: 'claim',
});

const claim = (
  id: string,
  attribute: string,
  value: string,
  refs: string[],
  extra: Record<string, unknown> = {}
) => ({
  id,
  data: {
    v: FACT_VERSION,
    subjectId: 'self',
    attribute,
    value,
    validFrom: AT,
    validTo: null,
    learnedAt: AT,
    retiredAt: null,
    supersededBy: null,
    source: 'dynamic_facts',
    sourceEpisodeId: null,
    provenance: 'inferred',
    provenanceSpan: span,
    confidence: 0.8,
    sensitive: false,
    forgottenAt: null,
    lastConfirmedAt: AT,
    corroborations: [],
    belief: initialBelief({ kind: 'claim', speaker: 'system_inference', confidence: 0.8 }),
    epistemicState: 'asserted',
    agmLastOp: 'EXP',
    scope: [],
    supersedesIds: [],
    contradictsIds: [],
    derivedFromIds: [],
    confirmationState: 'not_required',
    retractedByUser: false,
    sourceRefs: refs.map((r) => `dynamic_facts:${r}`),
    ...extra,
  },
});

const FERNMERE = claim('c_fernmere', 'city', 'Fernmere', ['d_fernmere']);
const COPPERVALE = claim('c_coppervale', 'city', 'Coppervale', ['d_coppervale'], {
  retiredAt: AT,
  validTo: AT,
  supersededBy: 'c_fernmere',
  epistemicState: 'superseded',
});

function storeOf(over: Partial<VectorRecallStore>): VectorRecallStore {
  return {
    facts: async () => [],
    summaries: async () => [],
    forgotten: async () => [],
    canonicalFacts: async () => [FERNMERE, COPPERVALE],
    ...over,
  };
}

async function started(store: VectorRecallStore) {
  const stored = createStoredVectors(store, 'u1', Promise.resolve(MODEL));
  const snapshot = await loadRecallSnapshot(stored.store, 'u1');
  return { stored, snapshot };
}

const BOTH = [
  oldDoc('d_coppervale', 'city', 'Coppervale'),
  oldDoc('d_fernmere', 'city', 'Fernmere'),
];

describe('facts found by meaning with MEMORY_ONE_STORE=on', () => {
  beforeEach(() => vi.stubEnv('MEMORY_ONE_STORE', 'on'));
  afterEach(() => vi.unstubAllEnvs());

  it('never brings back a fact the one store retired', async () => {
    const { stored } = await started(storeOf({ nearest: async () => BOTH }));
    expect((await stored.nearest(V)).map((i) => i.text)).toEqual(['they city: Fernmere']);
  });

  it('finds nothing for a document the one store does not hold', async () => {
    const nearest = async () => [oldDoc('d_unknown', 'city', 'Fernmere')];
    const { stored } = await started(storeOf({ nearest }));
    expect(await stored.nearest(V)).toEqual([]);
  });

  it('honours a forgotten topic, and a forget marked only on the old document', async () => {
    const marked = [oldDoc('d_fernmere', 'city', 'Fernmere', { forgottenAt: AT })];
    const { stored } = await started(storeOf({ nearest: async () => marked }));
    expect(await stored.nearest(V)).toEqual([]);
    const topics = await started(
      storeOf({ nearest: async () => BOTH, forgotten: async () => [storedTopic('Fernmere')] })
    );
    expect(await topics.stored.nearest(V)).toEqual([]);
  });

  it('gives the index stored vectors, so the claims are not embedded again', async () => {
    const { stored, snapshot } = await started(storeOf({ facts: async () => BOTH }));
    expect(factItems(snapshot.facts, undefined, stored)).toEqual([
      expect.objectContaining({ text: 'they city: Fernmere', vector: V }),
    ]);
  });

  it('still loads the claims when the stored vectors cannot be read', async () => {
    const facts = async () => Promise.reject(new Error('unavailable'));
    const { snapshot } = await started(storeOf({ facts }));
    expect(snapshot.facts.map((f) => f.value)).toEqual(['Fernmere']);
  });
});

describe('with MEMORY_ONE_STORE=shadow', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('reads the old facts once per call start, not again for the claims', async () => {
    vi.stubEnv('MEMORY_ONE_STORE', 'shadow');
    const facts = vi.fn(async () => BOTH);
    const canonicalFacts = vi.fn(async () => [FERNMERE]);
    await started(storeOf({ facts, canonicalFacts }));
    expect(canonicalFacts).toHaveBeenCalledTimes(1);
    expect(facts).toHaveBeenCalledTimes(1);
  });
});

describe('with MEMORY_ONE_STORE off', () => {
  it('answers from dynamic_facts, as before', async () => {
    const { stored } = await started(storeOf({ nearest: async () => BOTH }));
    expect((await stored.nearest(V)).map((i) => i.text)).toEqual([
      'they city: Coppervale',
      'they city: Fernmere',
    ]);
  });
});
