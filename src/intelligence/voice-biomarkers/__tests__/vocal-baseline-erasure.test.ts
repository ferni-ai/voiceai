/**
 * 30-Day Vocal Baseline Persistence, GDPR Erasure, Export & Zero-PII Logger-Spy Tests
 *
 * Fictional caller fixtures only (Sam Rivera, Mia, Biscuit).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Firestore } from '@google-cloud/firestore';

const logRecords = vi.hoisted(
  () => [] as Array<{ module: string; level: string; args: unknown[] }>
);

vi.mock('../../../utils/safe-logger.js', () => ({
  createLogger: (opts: { module?: string } = {}) => {
    const mod = opts.module ?? 'unknown';
    const capture =
      (level: string) =>
      (...args: unknown[]) => {
        logRecords.push({ module: mod, level, args });
      };
    return {
      debug: capture('debug'),
      info: capture('info'),
      warn: capture('warn'),
      error: capture('error'),
      child: () => ({
        debug: capture('debug'),
        info: capture('info'),
        warn: capture('warn'),
        error: capture('error'),
      }),
    };
  },
  getLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    child: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
  }),
}));

vi.mock('../../../services/outreach/outreach-intelligence.js', () => ({
  eraseUserOutreachData: vi.fn().mockResolvedValue(undefined),
}));

import {
  cacheVocalBaseline,
  clearCachedVocalBaseline,
  getCachedVocalBaseline,
  getVocalBiomarkerSidecar,
  isVocalBaselineErased,
  recordVocalBiomarkerObservation,
  removeVocalBiomarkerSidecar,
} from '../index.js';
import { updateRollingBaseline } from '../rolling-baseline.js';
import type { VocalBiomarkerObservation } from '../types.js';
import {
  createFirestoreVocalBaselinePort,
  saveVocalBaseline,
} from '../../../services/stores/vocal-baseline-store.js';
import {
  eraseUserRecord,
  findUserRecordRemnants,
} from '../../../services/platform/erase-user-record.js';
import { ERASED_STORES } from '../../../services/platform/user-stores.js';
import {
  EXPORTED_STORES,
  KNOWN_USER_STORES,
} from '../../../services/platform/user-records-export.js';
import { backgroundTurnVoice } from '../../../agents/multi-agent/background-voice-emotion.js';

const FICTIONAL_UID = 'samRiveraTestUid000000000001';
const PII_TOKENS = [
  FICTIONAL_UID,
  'Sam Rivera',
  'sam.rivera@example.test',
  '555-0199',
  'Mia',
  'Biscuit',
];

function makeInMemoryFirestore() {
  const docs = new Map<string, Record<string, unknown>>();
  const docRef = (path: string) => ({
    path,
    get: async () => {
      const data = docs.get(path);
      return { exists: data !== undefined, data: () => (data ? { ...data } : undefined) };
    },
    set: async (data: Record<string, unknown>) => {
      docs.set(path, { ...data });
    },
    update: async (data: Record<string, unknown>) => {
      const prev = docs.get(path);
      if (!prev) throw Object.assign(new Error('NOT_FOUND'), { code: 5 });
      docs.set(path, { ...prev, ...data });
    },
    delete: async () => {
      docs.delete(path);
    },
    listCollections: async () =>
      [
        ...new Set(
          [...docs.keys()]
            .filter((k) => k.startsWith(`${path}/`))
            .map((k) => k.slice(path.length + 1).split('/')[0])
        ),
      ].map((id) => ({ id })),
    collection: (sub: string) => colRef(`${path}/${sub}`),
  });
  const colRef = (prefix: string) => ({
    doc: (id: string) => docRef(`${prefix}/${id}`),
    get: async () => {
      const matched = [...docs.entries()]
        .filter(([k]) => k.startsWith(`${prefix}/`) && !k.slice(prefix.length + 1).includes('/'))
        .map(([k, v]) => ({
          id: k.slice(prefix.length + 1),
          data: () => ({ ...v }),
          ref: docRef(k),
        }));
      return { empty: matched.length === 0, docs: matched };
    },
  });
  const db = {
    collection: (name: string) => colRef(name),
    recursiveDelete: async (ref: { path: string }) => {
      for (const key of [...docs.keys()]) {
        if (key === ref.path || key.startsWith(`${ref.path}/`)) docs.delete(key);
      }
    },
  };
  return { db: db as unknown as Firestore, docs };
}

function baseObs(
  timestampMs: number,
  overrides: Partial<VocalBiomarkerObservation> = {}
): VocalBiomarkerObservation {
  return {
    timestampMs,
    voicedMs: 2000,
    pitchHz: 165,
    energyDb: -22,
    speechRateWps: 3.0,
    jitter: 0.008,
    shimmer: 0.025,
    breathiness: 0.1,
    hnrDb: 21,
    f0TremorDepth: 0.005,
    spectralTiltDb: 8,
    ...overrides,
  };
}

afterEach(() => {
  clearCachedVocalBaseline(FICTIONAL_UID, false);
  removeVocalBiomarkerSidecar('sess-sam-1');
  logRecords.length = 0;
});

describe('30-day vocal_baseline persistence, GDPR erasure, export & zero-PII logging', () => {
  it('persists scalar baseline at bogle_users/{uid}/vocal_baseline/current with zero raw audio', async () => {
    const { db, docs } = makeInMemoryFirestore();
    const port = createFirestoreVocalBaselinePort(db);
    const snap = updateRollingBaseline(null, baseObs(1_700_000_000_000))!;

    await saveVocalBaseline(FICTIONAL_UID, snap, db);
    const path = `bogle_users/${FICTIONAL_UID}/vocal_baseline/current`;
    expect(docs.has(path)).toBe(true);
    const stored = docs.get(path)!;
    expect('samples' in stored).toBe(false);
    expect('pcm' in stored).toBe(false);
    expect('audio' in stored).toBe(false);

    const loaded = await port.load(FICTIONAL_UID);
    expect(loaded?.pitchSt).toBeCloseTo(snap.pitchSt, 5);
    expect(loaded?.windowDays).toBe(30);

    const deleted = await port.erase(FICTIONAL_UID);
    expect(deleted).toBe(1);
    expect(docs.has(path)).toBe(false);
  });

  it('GDPR eraseUserRecord leaves 0 vocal_baseline docs and evicts in-memory cache + sidecars', async () => {
    const { db, docs } = makeInMemoryFirestore();
    const env = { VOCAL_BIOMARKER_SIDECAR: 'on' };
    const snap = updateRollingBaseline(null, baseObs(1_700_000_000_000))!;
    const userRecordStore = [{ collection: 'bogle_users', doc: 'uid' as const }];

    await saveVocalBaseline(FICTIONAL_UID, snap, db);
    cacheVocalBaseline(FICTIONAL_UID, snap);
    recordVocalBiomarkerObservation(
      'sess-sam-1',
      baseObs(10_000, { voicedMs: 6000 }),
      FICTIONAL_UID,
      env
    );
    expect(ERASED_STORES).toContainEqual(userRecordStore[0]);
    expect(await findUserRecordRemnants(db, FICTIONAL_UID, userRecordStore)).toEqual([
      'bogle_users/{uid}',
    ]);
    expect(getCachedVocalBaseline(FICTIONAL_UID)).toBeDefined();
    expect(getVocalBiomarkerSidecar('sess-sam-1', FICTIONAL_UID).getBaseline()).not.toBeNull();

    await eraseUserRecord(FICTIONAL_UID, db, userRecordStore, []);

    const remainingDocs = [...docs.keys()].filter((k) =>
      k.startsWith(`bogle_users/${FICTIONAL_UID}/vocal_baseline/`)
    );
    expect(remainingDocs).toHaveLength(0);
    expect(await findUserRecordRemnants(db, FICTIONAL_UID, userRecordStore)).toEqual([]);
    expect(getCachedVocalBaseline(FICTIONAL_UID)).toBeUndefined();
    expect(isVocalBaselineErased(FICTIONAL_UID)).toBe(true);
  });

  it('registers vocal_baseline in user-records-export allowlist and KNOWN_USER_STORES', () => {
    expect(EXPORTED_STORES.bogle_users).toContain('vocal_baseline');
    expect(KNOWN_USER_STORES).toContain('bogle_users/{uid}/vocal_baseline');
  });

  it('logger-spy: hits every new logger module (>=1 hit each) and emits ZERO PII tokens', async () => {
    const { db } = makeInMemoryFirestore();
    const port = createFirestoreVocalBaselinePort(db);
    const env = { VOCAL_BIOMARKER_SIDECAR: 'on' };
    const snap = updateRollingBaseline(null, baseObs(1_700_000_000_000))!;

    updateRollingBaseline(snap, baseObs(1_700_000_005_000));
    await saveVocalBaseline(FICTIONAL_UID, snap, db);
    await port.load(FICTIONAL_UID);
    recordVocalBiomarkerObservation(
      'sess-sam-1',
      baseObs(10_000, { voicedMs: 6000 }),
      FICTIONAL_UID,
      env
    );
    backgroundTurnVoice(
      {
        primary: 'neutral',
        confidence: 0.85,
        valence: 0,
        arousal: 0.1,
        dominance: 0,
        stressLevel: 0.2,
        anxietyMarkers: false,
        sampleCount: 16000,
        processingTimeMs: 2,
        prosody: {
          pitchMean: 165,
          pitchVariance: 8,
          pitchRange: 30,
          pitchContour: 'flat',
          energyMean: -22,
          energyVariance: 2,
          energyPeaks: 1,
          speechRate: 4.5,
          pauseDuration: 100,
          pauseFrequency: 2,
          jitter: 0.01,
          shimmer: 0.03,
          breathiness: 0.1,
          utteranceDuration: 6000,
          speakingRatio: 1,
        },
      },
      { BACKGROUND_VOICE_EMOTION: 'on', VOCAL_BIOMARKER_SIDECAR: 'on' },
      { sessionId: 'sess-sam-1', nowMs: 12_000 }
    );
    await eraseUserRecord(FICTIONAL_UID, db, [{ collection: 'bogle_users', doc: 'uid' }], []);

    for (const moduleName of [
      'VocalBaseline',
      'VocalBiomarkerSidecar',
      'VocalBaselineStore',
      'BackgroundVoiceEmotion',
    ]) {
      const hits = logRecords.filter((r) => r.module === moduleName);
      expect(hits.length, `expected >=1 log hit for ${moduleName}`).toBeGreaterThanOrEqual(1);
    }

    const serialized = JSON.stringify(logRecords);
    for (const token of PII_TOKENS) {
      expect(serialized, `PII token "${token}" leaked in logs`).not.toContain(token);
    }
  });
});
