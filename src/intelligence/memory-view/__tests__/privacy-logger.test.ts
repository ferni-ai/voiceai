/**
 * Per-module module-load logger spy privacy test for PR 4.2:
 * snapshots every logger call at module load (before Vitest clearMocks)
 * and asserts >= 1 spy hit per logger-bearing module + 0 PII leaks.
 */
import type { Firestore } from '@google-cloud/firestore';
import { describe, expect, it, vi } from 'vitest';
import { FACT_VERSION } from '../../../memory/facts/fact.js';

interface RecordedLog {
  module: string;
  level: string;
  args: unknown[];
}

const { recordedLogs } = vi.hoisted(() => {
  const recordedLogs: RecordedLog[] = [];
  return { recordedLogs };
});

vi.mock('../../../utils/safe-logger.js', () => {
  const makeLogger = (opts?: string | { module?: string }) => {
    const mod = typeof opts === 'string' ? opts : (opts?.module ?? 'unknown');
    const rec =
      (level: string) =>
      (...args: unknown[]) => {
        recordedLogs.push({ module: mod, level, args });
      };
    return {
      debug: rec('debug'),
      info: rec('info'),
      warn: rec('warn'),
      error: rec('error'),
      child: () => ({
        debug: rec('debug'),
        info: rec('info'),
        warn: rec('warn'),
        error: rec('error'),
      }),
    };
  };
  return {
    createLogger: makeLogger,
    getLogger: () => makeLogger('default'),
  };
});

vi.mock('../../../memory/retrieval/conversation-index.js', () => ({
  removeConversationDocument: vi.fn(async () => undefined),
}));
vi.mock('../../../memory/retrieval/semantic-memory-search.js', () => ({
  removeIndexedMemory: vi.fn(async () => undefined),
}));

const { buildCanonicalKnownView } = await import('../canonical.js');
const { applyCanonicalAction } = await import('../canonical-actions.js');
const { createCanonicalMemoryViewReader } =
  await import('../../../memory/storage/canonical-memory-view-reader.js');
const { createCanonicalMemoryViewActionStore } =
  await import('../../../memory/storage/canonical-memory-view-actions.js');

const PII_TOKENS = [
  'Sam Rivera',
  'Mia',
  'Biscuit',
  '555-0192',
  '5550192',
  'sam.rivera@example.com',
  'peanut allergy',
];

function createMiniFirestore() {
  const docs = new Map<string, Record<string, unknown>>();
  const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
  const makeDocRef = (path: string) => ({
    path,
    id: path.split('/').pop()!,
    collection: (name: string) => makeColRef(`${path}/${name}`),
    async get() {
      const data = docs.get(path);
      return {
        id: path.split('/').pop()!,
        ref: makeDocRef(path),
        exists: data !== undefined,
        data: () => (data ? clone(data) : undefined),
      };
    },
    async set(data: Record<string, unknown>, opts?: { merge?: boolean }) {
      const prev = opts?.merge ? (docs.get(path) ?? {}) : {};
      docs.set(path, { ...prev, ...clone(data) });
    },
    async update(patch: Record<string, unknown>) {
      const prev = docs.get(path) ?? {};
      docs.set(path, { ...prev, ...clone(patch) });
    },
    async delete() {
      docs.delete(path);
    },
  });
  const makeColRef = (path: string) => ({
    path,
    doc: (id: string) => makeDocRef(`${path}/${id}`),
    limit: () => makeColRef(path),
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
    batch: () => {
      const ops: Array<() => Promise<void>> = [];
      return {
        update: (ref: ReturnType<typeof makeDocRef>, patch: Record<string, unknown>) =>
          void ops.push(() => ref.update(patch)),
        delete: (ref: ReturnType<typeof makeDocRef>) => void ops.push(() => ref.delete()),
        commit: async () => {
          for (const op of ops) await op();
        },
      };
    },
    runTransaction: async <T>(fn: (tx: unknown) => Promise<T>) =>
      fn({
        get: (ref: ReturnType<typeof makeDocRef>) => ref.get(),
        update: (ref: ReturnType<typeof makeDocRef>, p: Record<string, unknown>) =>
          void ref.update(p),
        set: (
          ref: ReturnType<typeof makeDocRef>,
          d: Record<string, unknown>,
          o?: { merge?: boolean }
        ) => void ref.set(d, o),
        delete: (ref: ReturnType<typeof makeDocRef>) => void ref.delete(),
      }),
  };
}

describe('PR 4.2 per-module logger spy privacy invariants', () => {
  it('records >= 1 log hit per logger-bearing module with zero PII leaks', async () => {
    const db = createMiniFirestore();
    const uid = 'uid_privacy_sam_rivera';
    db.docs.set(`bogle_users/${uid}/facts/c_pii`, {
      v: FACT_VERSION,
      subjectId: 'person_mia',
      attribute: 'health_note',
      value: 'Sam Rivera noted Mia peanut allergy and Biscuit checkup',
      validFrom: '2026-10-01T12:00:00.000Z',
      validTo: null,
      learnedAt: '2026-10-01T12:00:00.000Z',
      retiredAt: null,
      supersededBy: null,
      sourceEpisodeId: 'ep_1',
      source: 'deep_extraction',
      provenance: 'user_said',
      confidence: 0.9,
      sensitive: true,
      forgottenAt: null,
      lastConfirmedAt: '2026-10-01T12:00:00.000Z',
      provenanceSpan: {
        speaker: 'caller',
        personaId: null,
        sourceKind: 'voice_turn',
        sessionId: 's_1',
        turnId: 't_1',
        charSpan: null,
        quoteHash: null,
        quotePreview: 'Sam Rivera said Mia has a peanut allergy; call 555-0192',
        externalUri: null,
        utteredAt: '2026-10-01T12:00:00.000Z',
        kind: 'evidence',
      },
      corroborations: [],
      belief: {
        mean: 0.9,
        variance: 0.03,
        observationCount: 1,
        calibrationBucket: 'direct_single',
      },
      epistemicState: 'asserted',
      agmLastOp: 'EXP',
      scope: [],
      supersedesIds: [],
      contradictsIds: [],
      derivedFromIds: [],
      confirmationState: 'not_required',
      retractedByUser: false,
      sourceRefs: [],
    });
    db.docs.set(`bogle_users/${uid}/ontology_predictions/p_pii`, {
      kind: 'anticipation',
      horizon: 'short_term',
      summary: 'Follow up with sam.rivera@example.com about Biscuit',
      probability: 0.8,
      status: 'active',
      createdAt: '2026-10-01T12:00:00.000Z',
      forgottenAt: null,
    });

    const reader = createCanonicalMemoryViewReader(() => db as unknown as Firestore);
    const actionStore = createCanonicalMemoryViewActionStore(() => db as unknown as Firestore);
    const claims = await reader.canonicalClaims(uid);
    const predictions = await reader.canonicalPredictions(uid);

    buildCanonicalKnownView(
      { claims, predictions, forgotten: [] },
      new Date('2026-10-15T00:00:00.000Z'),
      false
    );

    await applyCanonicalAction(
      uid,
      { kind: 'claim', id: 'c_pii' },
      { action: 'confirm' },
      { store: actionStore, now: new Date('2026-10-15T00:00:00.000Z') }
    );
    await applyCanonicalAction(
      uid,
      { kind: 'claim', id: 'c_pii' },
      { action: 'hard_forget' },
      { store: actionStore, now: new Date('2026-10-15T00:00:00.000Z') }
    );

    const requiredModules = [
      'CanonicalMemoryView',
      'CanonicalMemoryActions',
      'CanonicalMemoryViewReader',
      'CanonicalMemoryViewActions',
    ];

    for (const mod of requiredModules) {
      const hits = recordedLogs.filter((entry) => entry.module === mod);
      expect(hits.length, `expected >= 1 log hit for ${mod}`).toBeGreaterThanOrEqual(1);
    }

    const serialized = JSON.stringify(recordedLogs);
    for (const token of PII_TOKENS) {
      expect(serialized, `PII token leaked in logs: ${token}`).not.toContain(token);
    }
  });
});
