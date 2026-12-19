/**
 * PR 1.3 tests: MEMORY_ONE_STORE (off/shadow/on), persisted forgetGeneration invalidation
 * across restart & fail-closed guards, STALE_DAYS, and zero-PII logging.
 * Fictional fixtures: Sam Rivera, Mia, Biscuit, 555-0142, sam@example.com.
 */
import type { Firestore } from '@google-cloud/firestore';
import { describe, expect, it, vi } from 'vitest';

const logCalls = vi.hoisted(() => [] as Array<{ level: string; args: unknown[] }>);
const loggerSpies = vi.hoisted(() => {
  const mk = (level: string) =>
    vi.fn((...args: unknown[]) => {
      logCalls.push({ level, args });
    });
  return { info: mk('info'), warn: mk('warn'), error: mk('error'), debug: mk('debug') };
});

vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../utils/safe-logger.js')>();
  const logger = { ...loggerSpies, child: () => logger };
  return { ...real, createLogger: () => logger };
});

// Snapshot references captured at module load time before any Vitest clearMocks.
const MODULE_INFO_SPY = loggerSpies.info;
const MODULE_WARN_SPY = loggerSpies.warn;

import { buildPersonModel } from '../../../intelligence/person-model/index.js';
import { initialBelief } from '../../../memory/domain/belief.js';
import { buildProvenanceSpan } from '../../../memory/domain/provenance.js';
import { FACT_VERSION, FACT_VERSION_V1 } from '../../../memory/facts/fact.js';
import {
  loadPersonModelInputs,
  PERSON_MODEL_STALE_DAYS,
  readPersonModel,
  savePersonModel,
} from '../person-model-store.js';
import { fakeFirestore } from './fake-firestore.js';

const NOW = new Date('2026-12-09T12:00:00.000Z');
const NOW_ISO = NOW.toISOString();
const PAST_ISO = '2026-11-15T12:00:00.000Z';
const SENTINELS = [
  'Sam Rivera',
  'Mia',
  'Biscuit',
  '555-0142',
  'sam@example.com',
  'secret-quote-sentinel-77',
] as const;

const V1_BASE = {
  v: FACT_VERSION_V1,
  validFrom: PAST_ISO,
  validTo: null,
  learnedAt: NOW_ISO,
  retiredAt: null,
  supersededBy: null,
  sourceEpisodeId: 'call-sam-1',
  source: 'after_call',
  provenance: 'user_said',
  confidence: 0.92,
  sensitive: false,
  forgottenAt: null,
  lastConfirmedAt: NOW_ISO,
};

function makeV2Fact(id: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const span = buildProvenanceSpan({
    speaker: 'caller',
    sourceKind: 'after_call_summary',
    utteredAt: NOW_ISO,
    kind: 'evidence',
    sessionId: 'call-sam-1',
    quote: 'Sam Rivera spoke about Mia and Biscuit secret-quote-sentinel-77',
  });
  return {
    ...V1_BASE,
    v: FACT_VERSION,
    subjectId: 'person:mia',
    attribute: 'relation',
    value: 'sister',
    provenanceSpan: span,
    corroborations: [],
    belief: initialBelief({ kind: 'evidence', speaker: 'caller', confidence: 0.92 }),
    epistemicState: 'asserted',
    agmLastOp: 'EXP',
    scope: [],
    supersedesIds: [],
    contradictsIds: [],
    derivedFromIds: [],
    confirmationState: 'not_required',
    retractedByUser: false,
    sourceRefs: [`dynamic_facts:${id}`],
    ...overrides,
  };
}

function wrapUserSubcollections(
  db: Firestore,
  onSub: (sub: string, raw: Record<string, unknown>) => unknown
): Firestore {
  const raw = db as unknown as {
    collection: (name: string) => { doc: (id: string) => Record<string, unknown> };
    runTransaction: Firestore['runTransaction'];
  };
  return {
    ...raw,
    collection: (name: string) => {
      const c = raw.collection(name);
      return {
        ...c,
        doc: (id: string) => {
          const d = c.doc(id);
          const origSub = d.collection as (sub: string) => Record<string, unknown>;
          return { ...d, collection: (sub: string) => onSub(sub, origSub(sub)) };
        },
      };
    },
  } as unknown as Firestore;
}

function spySubs(db: Firestore): { db: Firestore; touched: string[] } {
  const touched: string[] = [];
  const wrapped = wrapUserSubcollections(db, (sub, raw) => {
    touched.push(sub);
    return raw;
  });
  return { db: wrapped, touched };
}

describe('person-model-store canonical facts (MEMORY_ONE_STORE)', () => {
  it('MEMORY_ONE_STORE=off is byte-identical and never reads facts; shadow keeps legacy', async () => {
    const uid = 'sam-off-001';
    const fake = fakeFirestore({ directions: true });
    fake.docs.set(`bogle_users/${uid}`, { preferences: { timezone: 'America/New_York' } });
    fake.docs.set(`bogle_users/${uid}/summaries/s1`, {
      sessionId: 'call-1',
      timestamp: NOW_ISO,
      mainTopics: ['gardening'],
    });
    fake.docs.set(`bogle_users/${uid}/dynamic_facts/df1`, {
      entityName: 'Mia',
      key: 'relation',
      value: 'sister',
      confidence: 0.9,
      extractedAt: NOW_ISO,
    });
    fake.docs.set(
      `bogle_users/${uid}/facts/cf1`,
      makeV2Fact('cf1', { subjectId: 'person:biscuit', attribute: 'pet', value: 'golden' })
    );
    fake.docs.set(`bogle_users/${uid}/memory_state/forgotten`, { topics: [], generation: 2 });

    const off = spySubs(fake.db);
    const inputsOff = await loadPersonModelInputs(off.db, uid, { MEMORY_ONE_STORE: 'off' });
    const inputsDefault = await loadPersonModelInputs(off.db, uid, {});
    if (!inputsOff) throw new Error('expected inputsOff');

    expect(inputsOff).toEqual(inputsDefault);
    expect(off.touched).toContain('dynamic_facts');
    expect(off.touched).not.toContain('facts');
    expect(inputsOff.factsSource).toBeUndefined();
    const model = buildPersonModel(inputsOff, NOW);
    expect(model.people.prov.sources[0]).toBe('dynamic_facts');
    expect(model.people.value.map((p) => p.name)).toEqual(['Mia']);

    const shadow = spySubs(fake.db);
    expect(await loadPersonModelInputs(shadow.db, uid, { MEMORY_ONE_STORE: 'shadow' })).toEqual(
      inputsOff
    );
    expect(shadow.touched).toContain('dynamic_facts');
    expect(shadow.touched).toContain('facts');
  });

  it('MEMORY_ONE_STORE=on reads canonical facts, filters invalid states, skips dynamic_facts', async () => {
    const uid = 'sam-on-002';
    const fake = fakeFirestore({ directions: true });
    fake.docs.set(`bogle_users/${uid}`, { preferences: { timezone: 'America/New_York' } });
    fake.docs.set(`bogle_users/${uid}/dynamic_facts/df1`, {
      entityName: 'LegacyOnly',
      key: 'relation',
      value: 'friend',
      confidence: 0.95,
      extractedAt: NOW_ISO,
    });
    fake.docs.set(`bogle_users/${uid}/facts/f-mia`, makeV2Fact('f-mia'));
    fake.docs.set(`bogle_users/${uid}/facts/f-biscuit-v1`, {
      ...V1_BASE,
      subjectId: 'person:biscuit',
      attribute: 'pet',
      value: 'golden retriever',
      confidence: 0.88,
    });
    const bad = [
      ['f-quar', { subjectId: 'person:quar', epistemicState: 'quarantined' }],
      ['f-ret', { subjectId: 'person:ret', epistemicState: 'retracted' }],
      ['f-forg', { subjectId: 'person:forg', forgottenAt: NOW_ISO }],
    ] as const;
    for (const [id, ov] of bad) fake.docs.set(`bogle_users/${uid}/facts/${id}`, makeV2Fact(id, ov));
    fake.docs.set(`bogle_users/${uid}/memory_state/forgotten`, { topics: [], generation: 3 });

    const on = spySubs(fake.db);
    const inputs = await loadPersonModelInputs(on.db, uid, { MEMORY_ONE_STORE: 'on' });
    if (!inputs) throw new Error('expected inputs');

    expect(on.touched).toContain('facts');
    expect(on.touched).not.toContain('dynamic_facts');
    expect(inputs.factsSource).toBe('facts');
    expect(inputs.facts.map((f) => f.entity).sort()).toEqual(['Biscuit', 'Mia']);
    const model = buildPersonModel(inputs, NOW);
    expect(model.people.prov.sources[0]).toBe('facts');
    expect(model.people.value.map((p) => p.name)).toEqual(['Mia']);
  });
});

describe('person-model-store persisted forgetGeneration, STALE_DAYS, and zero-PII logging', () => {
  it('invalidates cached sheet across restart on persisted forget bump and unreadable doc', async () => {
    const uid = 'sam-forget-003';
    const fake = fakeFirestore({ directions: true });
    fake.docs.set(`bogle_users/${uid}`, {});
    fake.docs.set(`bogle_users/${uid}/facts/f-mia`, makeV2Fact('f-mia'));
    fake.docs.set(`bogle_users/${uid}/memory_state/forgotten`, { topics: [], generation: 4 });

    const inputs = await loadPersonModelInputs(fake.db, uid, { MEMORY_ONE_STORE: 'on' });
    if (!inputs) throw new Error('expected inputs');
    const model = buildPersonModel(inputs, NOW);
    expect(model.forgetGeneration).toBe(4);
    expect(await savePersonModel(fake.db, uid, model, 'hash-4')).toBe('written');
    expect((await readPersonModel(fake.db, uid, { now: NOW }))?.forgetGeneration).toBe(4);

    // Simulate process restart and persisted forget bump (4 -> 5).
    fake.docs.set(`bogle_users/${uid}/memory_state/forgotten`, {
      topics: ['secret-quote-sentinel-77'],
      generation: 5,
    });
    vi.resetModules();
    const restarted = await import('../person-model-store.js');
    expect(await restarted.readPersonModel(fake.db, uid, { now: NOW })).toBeNull();
    expect(await savePersonModel(fake.db, uid, model, 'hash-stale')).toBe('stale');

    // Corrupt topics, corrupt generation, or read error all fail closed.
    fake.docs.set(`bogle_users/${uid}/memory_state/forgotten`, { topics: 42, generation: 4 });
    expect(await readPersonModel(fake.db, uid, { now: NOW })).toBeNull();
    fake.docs.set(`bogle_users/${uid}/memory_state/forgotten`, { topics: [], generation: 'bad' });
    expect(await readPersonModel(fake.db, uid, { now: NOW })).toBeNull();

    const err = new RangeError('Sam Rivera 555-0142 sam@example.com secret-quote-sentinel-77');
    const brokenDb = wrapUserSubcollections(fake.db, (sub, raw) =>
      sub !== 'memory_state'
        ? raw
        : {
            ...raw,
            doc: (id: string) => ({
              ...(raw.doc as (x: string) => Record<string, unknown>)(id),
              get: async () => Promise.reject(err),
            }),
          }
    );
    expect(await readPersonModel(brokenDb, uid, { now: NOW })).toBeNull();
  });

  it('enforces STALE_DAYS expiry boundary on readPersonModel when now is provided', async () => {
    const uid = 'sam-stale-004';
    const fake = fakeFirestore({ directions: true });
    fake.docs.set(`bogle_users/${uid}`, {});
    fake.docs.set(`bogle_users/${uid}/memory_state/forgotten`, { topics: [], generation: 1 });
    const inputs = await loadPersonModelInputs(fake.db, uid, { MEMORY_ONE_STORE: 'off' });
    if (!inputs) throw new Error('expected inputs');
    const model = buildPersonModel(inputs, NOW);
    expect(await savePersonModel(fake.db, uid, model, 'hash-fresh')).toBe('written');

    const dayMs = 86_400_000;
    const justFresh = new Date(NOW.getTime() + PERSON_MODEL_STALE_DAYS * dayMs - 1000);
    const expired = new Date(NOW.getTime() + PERSON_MODEL_STALE_DAYS * dayMs);
    const futureBuilt = new Date(NOW.getTime() - 1000);

    expect(await readPersonModel(fake.db, uid, { now: justFresh })).not.toBeNull();
    expect(await readPersonModel(fake.db, uid, { now: expired })).toBeNull();
    expect(await readPersonModel(fake.db, uid, { now: futureBuilt })).toBeNull();
  });

  it('emits non-vacuous structured logs with zero PII sentinel leakage', () => {
    const infoHits =
      MODULE_INFO_SPY.mock.calls.length + logCalls.filter((c) => c.level === 'info').length;
    const warnHits =
      MODULE_WARN_SPY.mock.calls.length + logCalls.filter((c) => c.level === 'warn').length;
    expect(infoHits).toBeGreaterThan(0);
    expect(warnHits).toBeGreaterThan(0);

    const serialized = JSON.stringify(logCalls);
    for (const sentinel of SENTINELS) {
      expect(serialized).not.toContain(sentinel);
    }
  });
});
