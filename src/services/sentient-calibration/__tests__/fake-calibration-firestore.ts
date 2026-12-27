import type { Firestore } from '@google-cloud/firestore';
import {
  asPredictionId,
  ONTOLOGY_SCHEMA_VERSION,
  type OntologyPrediction,
} from '../../../memory/ontology/index.js';
import type { StoredOutcomeEntry } from '../../outcomes/life-outcome-ledger.js';

export const TEST_NOW = new Date('2026-12-19T12:00:00.000Z');
export const HOUR_MS = 3_600_000;
export const isoHoursBefore = (h: number): string =>
  new Date(TEST_NOW.getTime() - h * HOUR_MS).toISOString();

export function makePrediction(overrides: Partial<OntologyPrediction> = {}): OntologyPrediction {
  const createdAt = overrides.createdAt ?? isoHoursBefore(20);
  return {
    v: ONTOLOGY_SCHEMA_VERSION,
    id: asPredictionId(overrides.id ?? 'pred_1'),
    userId: 'user_cal_1',
    kind: 'Prediction',
    horizon: 'near_term',
    summary: 'Private summary text that must never leak',
    rationale: 'Private rationale text that must never leak',
    targetEntityIds: [],
    targetHyperedgeIds: [],
    evidenceClaimIds: [],
    causalEdgeIds: [],
    dreamRunId: null,
    confidence: 0.8,
    belief: {
      mean: 0.8,
      variance: 0.04,
      observationCount: 5,
      calibrationBucket: 'direct_confirmed',
    },
    targetWindow: { startAt: createdAt, endAt: isoHoursBefore(1) },
    intervention: {
      channel: 'in_call_when_relevant',
      ownerPersonaId: 'ferni',
      framingHint: 'Check in warmly',
      optimalWindow: { startAt: createdAt, endAt: isoHoursBefore(1) },
      urgency: 0.4,
      expectedValue: 0.7,
      requiresFocusClear: false,
    },
    status: 'active',
    outcome: null,
    domain: 'health',
    sensitivity: 'ordinary',
    createdAt,
    updatedAt: createdAt,
    forgottenAt: null,
    ...overrides,
  };
}

export function makeOutcome(overrides: Partial<StoredOutcomeEntry> = {}): StoredOutcomeEntry {
  return {
    entryId: 'out_1',
    domain: 'sleep_hrv',
    horizonDays: 30,
    source: 'healthkit',
    baselineValue: 60,
    currentValue: 68,
    delta: 8,
    sampleDays: 7,
    recordedAt: isoHoursBefore(4),
    wellbeingScore: 5,
    socialVitalityScore: 4,
    schemaVersion: 1,
    ...overrides,
  };
}

export interface FakeFirestoreHandle {
  readonly db: Firestore;
  readonly store: Map<string, Record<string, unknown>>;
  readonly reads: string[];
  readonly writes: string[];
  readonly deletes: string[];
}

interface FakeState {
  readonly store: Map<string, Record<string, unknown>>;
  readonly reads: string[];
  readonly writes: string[];
  readonly deletes: string[];
  readonly throwOnPath?: string;
}

type DocFilter = (d: Record<string, unknown>) => boolean;

function docsInPrefix(
  store: Map<string, Record<string, unknown>>,
  prefix: string
): Array<{ id: string; data: Record<string, unknown> }> {
  return [...store.entries()]
    .filter(([k]) => k.startsWith(`${prefix}/`) && !k.slice(prefix.length + 1).includes('/'))
    .map(([k, v]) => ({ id: k.slice(prefix.length + 1), data: v }));
}

function buildQuery(
  state: FakeState,
  prefix: string,
  filters: DocFilter[] = [],
  lim = 500
): Record<string, unknown> {
  return {
    select: () => buildQuery(state, prefix, filters, lim),
    where: (field: string, op: string, val: unknown) =>
      buildQuery(
        state,
        prefix,
        [
          ...filters,
          (d) =>
            op === '=='
              ? d[field] === val
              : op === '>='
                ? typeof d[field] === 'string' && typeof val === 'string' && d[field] >= val
                : true,
        ],
        lim
      ),
    orderBy: () => buildQuery(state, prefix, filters, lim),
    limit: (n: number) => buildQuery(state, prefix, filters, n),
    get: () => {
      if (state.throwOnPath && prefix.includes(state.throwOnPath)) {
        return Promise.reject(new Error('simulated firestore failure'));
      }
      state.reads.push(`query:${prefix}`);
      const matched = docsInPrefix(state.store, prefix)
        .filter((d) => filters.every((fn) => fn(d.data)))
        .slice(0, lim);
      return Promise.resolve({
        empty: matched.length === 0,
        docs: matched.map((m) => ({ id: m.id, data: () => ({ ...m.data }) })),
      });
    },
  };
}

function buildDoc(state: FakeState, path: string): Record<string, unknown> {
  return {
    path,
    get: () => {
      state.reads.push(`get:${path}`);
      const found = state.store.get(path);
      return Promise.resolve({
        exists: found !== undefined,
        id: path.split('/').pop() ?? '',
        data: () => (found ? { ...found } : undefined),
      });
    },
    set: (data: Record<string, unknown>) => {
      state.writes.push(`set:${path}`);
      state.store.set(path, { ...data });
      return Promise.resolve();
    },
    delete: () => {
      state.deletes.push(path);
      state.store.delete(path);
      return Promise.resolve();
    },
    collection: (sub: string) => buildCol(state, `${path}/${sub}`),
  };
}

function buildCol(state: FakeState, prefix: string): Record<string, unknown> {
  return { ...buildQuery(state, prefix), doc: (id: string) => buildDoc(state, `${prefix}/${id}`) };
}

export function createFakeFirestore(opts: { throwOnPath?: string } = {}): FakeFirestoreHandle {
  const state: FakeState = {
    store: new Map(),
    reads: [],
    writes: [],
    deletes: [],
    throwOnPath: opts.throwOnPath,
  };
  return {
    db: { collection: (name: string) => buildCol(state, name) } as unknown as Firestore,
    store: state.store,
    reads: state.reads,
    writes: state.writes,
    deletes: state.deletes,
  };
}

export function seedEligibleUser(store: Map<string, Record<string, unknown>>, uid: string): void {
  store.set(`bogle_users/${uid}`, { lastContact: TEST_NOW.toISOString() });
  const pred = makePrediction({
    id: asPredictionId('pred_a'),
    userId: uid,
    createdAt: isoHoursBefore(18),
    status: 'confirmed',
    outcome: {
      resolvedAt: isoHoursBefore(4),
      outcome: 'confirmed',
      realizedScore: 1,
      brierError: 0.04,
      evidenceClaimIds: [],
      evidenceSessionId: null,
    },
  });
  const { id: _id, ...storedPred } = pred;
  store.set(`bogle_users/${uid}/ontology_predictions/pred_a`, storedPred);
  store.set(`bogle_users/${uid}/life_outcomes/out_1`, { ...makeOutcome(), wellbeingScore: 4 });
}
