import type { Firestore } from '@google-cloud/firestore';
import type { KnownStore } from '../known.js';
import type { ActionStore } from '../actions.js';
import { createCanonicalMemoryViewReader } from '../../../memory/storage/canonical-memory-view-reader.js';
import { createCanonicalMemoryViewActionStore } from '../../../memory/storage/canonical-memory-view-actions.js';
import { FACT_VERSION } from '../../../memory/facts/fact.js';

export const UID = 'user_sam_rivera';
export const NOW = new Date('2026-10-15T18:00:00.000Z');

/** Minimal in-memory Firestore double supporting nested collections, transactions, and batches. */
export function createFakeFirestore() {
  const docs = new Map<string, Record<string, unknown>>();
  const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

  const makeDocRef = (path: string) => ({
    path,
    id: path.split('/').pop() ?? path,
    collection: (name: string) => makeColRef(`${path}/${name}`),
    async get() {
      const data = docs.get(path);
      return {
        id: path.split('/').pop() ?? path,
        ref: makeDocRef(path),
        exists: data !== undefined,
        data: () => (data ? clone(data) : undefined),
        get: (field: string) => (data ? data[field] : undefined),
      };
    },
    async set(data: Record<string, unknown>, opts?: { merge?: boolean }) {
      const prev = opts?.merge ? (docs.get(path) ?? {}) : {};
      docs.set(path, { ...prev, ...clone(data) });
    },
    async update(patch: Record<string, unknown>) {
      const prev = docs.get(path);
      if (!prev) throw new Error(`Missing doc ${path}`);
      docs.set(path, { ...prev, ...clone(patch) });
    },
    async delete() {
      docs.delete(path);
    },
  });

  const makeColRef = (path: string) => ({
    path,
    doc: (id: string) => makeDocRef(`${path}/${id}`),
    limit(_n: number) {
      return makeColRef(path);
    },
    async get() {
      const prefix = `${path}/`;
      const matched = [...docs.entries()]
        .filter(([k]) => k.startsWith(prefix) && !k.slice(prefix.length).includes('/'))
        .map(([k, v]) => ({
          id: k.slice(prefix.length),
          ref: makeDocRef(k),
          exists: true,
          data: () => clone(v),
        }));
      return { docs: matched, empty: matched.length === 0 };
    },
  });

  return {
    docs,
    collection: (name: string) => makeColRef(name),
    batch() {
      const ops: Array<() => Promise<void>> = [];
      return {
        update: (ref: ReturnType<typeof makeDocRef>, patch: Record<string, unknown>) =>
          void ops.push(() => ref.update(patch)),
        set: (ref: ReturnType<typeof makeDocRef>, data: Record<string, unknown>) =>
          void ops.push(() => ref.set(data)),
        delete: (ref: ReturnType<typeof makeDocRef>) => void ops.push(() => ref.delete()),
        async commit() {
          await Promise.all(ops.map((op) => op()));
        },
      };
    },
    async runTransaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
      const tx = {
        get: (ref: ReturnType<typeof makeDocRef>) => ref.get(),
        update: (ref: ReturnType<typeof makeDocRef>, patch: Record<string, unknown>) =>
          void ref.update(patch),
        set: (
          ref: ReturnType<typeof makeDocRef>,
          data: Record<string, unknown>,
          opts?: { merge?: boolean }
        ) => void ref.set(data, opts),
        delete: (ref: ReturnType<typeof makeDocRef>) => void ref.delete(),
      };
      return fn(tx);
    },
  };
}

export type FakeFirestore = ReturnType<typeof createFakeFirestore>;

export function seedClaim(
  db: FakeFirestore,
  id: string,
  overrides: Record<string, unknown> = {}
): void {
  db.docs.set(`bogle_users/${UID}/facts/${id}`, {
    v: FACT_VERSION,
    subjectId: 'self',
    attribute: 'preference',
    value: 'Loves pour-over coffee in the morning',
    validFrom: '2026-10-01T12:00:00.000Z',
    validTo: null,
    learnedAt: '2026-10-01T12:00:00.000Z',
    retiredAt: null,
    supersededBy: null,
    sourceEpisodeId: 'ep_10',
    source: 'deep_extraction',
    provenance: 'inferred',
    confidence: 0.72,
    sensitive: false,
    forgottenAt: null,
    lastConfirmedAt: '2026-10-01T12:00:00.000Z',
    provenanceSpan: {
      speaker: 'caller',
      personaId: 'ferni',
      sourceKind: 'voice_turn',
      sessionId: 's_10',
      turnId: 't_3',
      charSpan: [0, 36],
      quoteHash: '0123456789abcdef',
      quotePreview: 'I love pour-over coffee every morning',
      externalUri: null,
      utteredAt: '2026-10-01T12:00:00.000Z',
      kind: 'evidence',
    },
    corroborations: [],
    belief: {
      mean: 0.72,
      variance: 0.08,
      observationCount: 1,
      calibrationBucket: 'single_inferred',
    },
    epistemicState: 'hypothesized',
    agmLastOp: 'EXP',
    scope: ['mornings_only'],
    supersedesIds: [],
    contradictsIds: ['other_c'],
    derivedFromIds: [],
    confirmationState: 'not_required',
    retractedByUser: false,
    sourceRefs: [],
    ...overrides,
  });
}

export function makeKnownStore(db: FakeFirestore, forgotten: string[] = []): KnownStore {
  const reader = createCanonicalMemoryViewReader(() => db as unknown as Firestore);
  return {
    facts: async () => [
      {
        id: 'legacy1',
        subject: 'you',
        detail: 'Legacy flat fact',
        learnedAt: '2026-10-01T00:00:00.000Z',
      },
    ],
    worldFacts: async () => [],
    mindModel: async () => null,
    pondering: async () => null,
    summaryDays: async () => new Map(),
    forgotten: async () => forgotten,
    canonicalClaims: reader.canonicalClaims,
    canonicalPredictions: reader.canonicalPredictions,
  };
}

export function makeActionStore(db: FakeFirestore): ActionStore {
  return {
    forgetFact: async () => null,
    correctFact: async () => ({ kind: 'not-found' }),
    world: {
      listOpen: async () => [],
      apply: async () => undefined,
      get: async () => null,
      forget: async () => undefined,
    },
    updateMind: async () => false,
    updatePondering: async () => false,
    forgetTopic: async () => ({ kind: 'forgotten' }),
    canonical: createCanonicalMemoryViewActionStore(() => db as unknown as Firestore),
  };
}
