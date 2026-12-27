/**
 * ONE_STORE_VECTORS through the per-turn hook: a fact far older than the newest 300 is recalled
 * from a question that shares none of its words. Only the stores and the embedding are fakes.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FACT_VERSION } from '../../../memory/facts/fact.js';
import { buildProvenanceSpan } from '../../../memory/domain/provenance.js';
import { initialBelief } from '../../../memory/domain/belief.js';
import type { FactVectorStore, StoredFactVector } from '../../../memory/ports/fact-vector-store.js';
import type { RetrievalEmbedder } from '../../../memory/recall/semantic-recall.js';
import { createMemoryRecall } from '../memory-recall-hook.js';

const day = (n: number): string => new Date(Date.UTC(2026, 0, 1) + n * 86_400_000).toISOString();
const claim = (n: number, attribute: string, value: string) => ({
  id: `claim-${n}`,
  data: {
    v: FACT_VERSION,
    subjectId: 'self',
    attribute,
    value,
    validFrom: day(n),
    validTo: null,
    learnedAt: day(n),
    retiredAt: null,
    supersededBy: null,
    source: 'dynamic_facts',
    sourceEpisodeId: null,
    provenance: 'inferred',
    provenanceSpan: buildProvenanceSpan({
      speaker: 'system_inference',
      sourceKind: 'backfill',
      utteredAt: day(n),
      kind: 'claim',
    }),
    confidence: 0.8,
    sensitive: false,
    forgottenAt: null,
    lastConfirmedAt: day(n),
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
    sourceRefs: [],
  },
});

/** The four oldest facts, all about pottery, then 320 newer ones about something else. */
const POTTERY = ['at the Larkspur studio', 'on Tuesdays', 'since spring', 'with a wheel'];
const CLAIMS = [
  ...POTTERY.map((p, i) => claim(i, 'other', `craft ${i}: pottery ${p}`)),
  ...Array.from({ length: 320 }, (_, i) => claim(i + 4, 'other', `errand ${i}: parcel ${i}`)),
];
/** "Throwing clay" and pottery mean the same here; everything else is unrelated. */
const embed: RetrievalEmbedder = async (texts) =>
  texts.map((t) => (/clay|pottery/i.test(t) ? [1, 0.05, 0] : [0.05, 0.05, 1]));

const settle = () =>
  new Promise((r) => {
    setTimeout(r, 5);
  });

async function ask(factVectors: FactVectorStore): Promise<string> {
  const recall = createMemoryRecall({
    userId: 'u-one-store',
    semantic: true,
    vectorIndex: false,
    embeddingModel: Promise.resolve('test-model'),
    embed,
    factVectors,
    store: {
      facts: async () => [],
      summaries: async () => [],
      forgotten: async () => [],
      canonicalFacts: async () => CLAIMS,
    },
    episodes: false,
    summaries: false,
  });
  await recall.ready;
  await settle();
  recall.noteFor('hey there');
  recall.newTurn();
  const said = 'so when did I start throwing clay around';
  recall.noteFor(said, { final: false });
  await settle();
  return recall.noteFor(said) ?? '';
}

function vectorStore(): FactVectorStore {
  let docs: StoredFactVector[] = [];
  return {
    load: async () => docs,
    save: async (_u, all) => {
      docs = [...docs, ...all];
    },
    remove: async (_u, ids) => {
      docs = docs.filter((d) => !ids.includes(d.id));
    },
  };
}

afterEach(() => vi.unstubAllEnvs());

describe('ONE_STORE_VECTORS in a call', () => {
  const on = (extra: Record<string, string> = {}) => {
    const env = { MEMORY_ONE_STORE: 'on', ONE_STORE_WHOLE_RECALL: 'on', ...extra };
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  };

  it('off: the old fact is out of reach, as before', async () => {
    on();
    const vectors = vectorStore();
    await ask(vectors);
    expect(await ask(vectors)).not.toContain('Larkspur');
  });

  it('on: once the calls before have filled the store, it is recalled', async () => {
    on({ ONE_STORE_VECTORS: 'on' });
    const vectors = vectorStore();
    expect(await ask(vectors)).not.toContain('Larkspur'); // 300 made, the oldest still to come
    await ask(vectors);
    const note = await ask(vectors);
    expect(note).toContain('pottery at the Larkspur studio');
    // The gate let the turn through, so the nearest four come, not two about one person
    for (const p of POTTERY) expect(note).toContain(p);
  });
});
