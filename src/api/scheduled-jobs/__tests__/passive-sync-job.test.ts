import type { IncomingMessage, ServerResponse } from 'http';
import type { Firestore } from '@google-cloud/firestore';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createFirestoreW7Store,
  disconnectAndPurgeW7Health,
  ingestW7DailyTotals,
  IOS_SENSOR_SYNC_STATE_COLLECTION,
  W7_SUMMARY_COLLECTION,
} from '../../../services/sensors/w7-health-ingestion.js';
import { loadSensorFMCoachingContext } from '../../../services/superhuman/sensor-fm-reader.js';
import { encodeUserBiometricWindow, handlePassiveSyncJob } from '../passive-sync-job.js';

const SENSOR_FM_LATEST_DOC_ID = 'sensor_fm_latest';

const { dbState } = vi.hoisted(() => ({
  dbState: { current: null as unknown },
}));

vi.mock('../../../utils/firestore-utils.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../utils/firestore-utils.js')>();
  return {
    ...actual,
    getFirestoreDb: () => dbState.current,
  };
});

/** Minimal in-memory Firestore fake supporting collection/doc/set/get/orderBy/limit/startAfter/where/delete. */
function createFakeFirestore() {
  const docs = new Map<string, Record<string, unknown>>();

  const makeSnap = (path: string) => {
    const id = path.split('/').pop() ?? '';
    const data = docs.get(path);
    return {
      id,
      exists: data !== undefined,
      data: () => (data ? { ...data } : undefined),
      ref: makeDocRef(path),
    };
  };

  function makeDocRef(path: string) {
    return {
      id: path.split('/').pop() ?? '',
      path,
      async get() {
        return makeSnap(path);
      },
      async set(val: Record<string, unknown>, opts?: { merge?: boolean }) {
        const prev = opts?.merge ? (docs.get(path) ?? {}) : {};
        docs.set(path, { ...prev, ...val });
      },
      async delete() {
        docs.delete(path);
      },
      collection(sub: string) {
        return makeColRef(`${path}/${sub}`);
      },
    };
  }

  function makeColRef(prefix: string) {
    let whereFilter: { field: string; op: string; val: unknown } | null = null;
    let orderField: string | null = null;
    let orderDir: 'asc' | 'desc' = 'asc';
    let limitN: number | null = null;
    let startAfterId: string | null = null;

    const query = {
      doc(id: string) {
        return makeDocRef(`${prefix}/${id}`);
      },
      where(field: string, op: string, val: unknown) {
        whereFilter = { field, op, val };
        return query;
      },
      orderBy(field: string, dir: 'asc' | 'desc' = 'asc') {
        orderField = field;
        orderDir = dir;
        return query;
      },
      limit(n: number) {
        limitN = n;
        return query;
      },
      startAfter(docSnap: { id: string }) {
        startAfterId = docSnap.id;
        return query;
      },
      async get() {
        const depth = prefix.split('/').length + 1;
        let matches = Array.from(docs.entries())
          .filter(([k]) => k.startsWith(`${prefix}/`) && k.split('/').length === depth)
          .map(([k]) => makeSnap(k));
        if (whereFilter) {
          const { field, op, val } = whereFilter;
          matches = matches.filter((s) => {
            const v = s.data()?.[field];
            if (op === '<') return typeof v === 'string' && typeof val === 'string' && v < val;
            if (op === '==') return v === val;
            return true;
          });
        }
        if (orderField) {
          const f = orderField;
          matches.sort((a, b) => {
            const av = f === '__name__' ? a.id : String(a.data()?.[f] ?? '');
            const bv = f === '__name__' ? b.id : String(b.data()?.[f] ?? '');
            return orderDir === 'desc' ? bv.localeCompare(av) : av.localeCompare(bv);
          });
        }
        if (startAfterId) {
          const idx = matches.findIndex((s) => s.id === startAfterId);
          matches = idx >= 0 ? matches.slice(idx + 1) : [];
        }
        if (limitN !== null) matches = matches.slice(0, limitN);
        return { empty: matches.length === 0, docs: matches };
      },
    };
    return query;
  }

  const hooks = { beforeTransaction: async () => {} };
  type Ref = ReturnType<typeof makeDocRef>;
  const db = {
    collection: (name: string) => makeColRef(name),
    async runTransaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
      await hooks.beforeTransaction();
      return fn({
        get: (ref: Ref) => ref.get(),
        set: (ref: Ref, val: Record<string, unknown>, opts?: { merge?: boolean }) =>
          void ref.set(val, opts),
      });
    },
  };
  return { docs, hooks, db: db as unknown as Firestore };
}

/** Every stored path for one person under the health summaries, and their sync state. */
const healthLeft = (docs: Map<string, Record<string, unknown>>, uid: string) =>
  [...docs.keys()].filter((k) => k.startsWith(`bogle_users/${uid}/${W7_SUMMARY_COLLECTION}/`));

async function runJob(): Promise<Record<string, unknown>> {
  let payload = '';
  const req = { url: '/api/jobs/passive-sync' } as IncomingMessage;
  const res = {
    writeHead: () => undefined,
    end: (body: string) => {
      payload = body;
    },
  } as unknown as ServerResponse;
  await handlePassiveSyncJob(req, res);
  return JSON.parse(payload) as Record<string, unknown>;
}

const DAY = {
  date: '2026-12-15',
  sleepMinutes: 445,
  hrvSdnnMs: 61,
  restingHeartRateBpm: 56,
  stepCount: 8400,
};
const ON = { IOS_SENSOR_PACK: 'on' };
const NOW = new Date('2026-12-16T12:00:00Z');

describe('passive-sync-job', () => {
  afterEach(() => {
    dbState.current = null;
  });

  it('encodes real W7 HealthKit and nested BiometricReading shapes and skips incomplete rows', () => {
    const off = encodeUserBiometricWindow(
      [
        {
          date: '2026-12-15',
          sleepMinutes: 420,
          hrvSdnnMs: 55,
          restingHeartRateBpm: 58,
          stepCount: 8000,
        },
      ],
      { SENSOR_FM_ENCODER: 'off' }
    );
    expect(off).toBeNull();

    // Missing HRV/RHR/steps must NOT be fabricated into a fake readiness tier.
    const incomplete = encodeUserBiometricWindow([{ date: '2026-12-15', sleepMinutes: 420 }], {
      SENSOR_FM_ENCODER: 'on',
    });
    expect(incomplete).toBeNull();

    // Real nested BiometricReading document shape from saveBiometricReading.
    const nested = encodeUserBiometricWindow(
      [
        {
          timestamp: Date.parse('2026-12-14T08:00:00Z'),
          sleep: { totalDuration: 460, sleepEfficiency: 90 },
          hrv: { rmssd: 65 },
          heartRate: { resting: 54 },
          activity: { steps: 9200 },
        },
        {
          timestamp: Date.parse('2026-12-15T08:00:00Z'),
          sleep: { totalDuration: 450, sleepEfficiency: 88 },
          hrv: { rmssd: 62 },
          heartRate: { resting: 55 },
          activity: { steps: 8700 },
        },
      ],
      { SENSOR_FM_ENCODER: 'on' }
    );
    expect(nested).not.toBeNull();
    expect(nested?.schemaVersion).toBe('sensor-fm-v1');
    expect(nested?.windowDays).toBe(2);
    expect(nested?.coachingContextLine).toContain('[SENSOR_FM 2d]');
  });

  it('reads stored W7 HealthKit summaries end-to-end through the job and serves them to the reader', async () => {
    const prevFm = process.env.SENSOR_FM_ENCODER;
    process.env.SENSOR_FM_ENCODER = 'on';
    const fake = createFakeFirestore();
    dbState.current = fake.db;

    try {
      const store = createFirestoreW7Store(fake.db);
      const ingested = await ingestW7DailyTotals(
        'u_w7',
        {
          dailyTotals: [
            {
              date: '2026-12-14',
              sleepMinutes: 455,
              hrvSdnnMs: 64,
              restingHeartRateBpm: 55,
              stepCount: 9100,
            },
            {
              date: '2026-12-15',
              sleepMinutes: 445,
              hrvSdnnMs: 61,
              restingHeartRateBpm: 56,
              stepCount: 8400,
            },
          ],
        },
        store,
        new Date('2026-12-16T12:00:00Z'),
        { IOS_SENSOR_PACK: 'on' }
      );
      expect(ingested.status).toBe('ingested');

      // Ensure erasing users are skipped even if synced.
      await ingestW7DailyTotals(
        'u_erasing',
        {
          dailyTotals: [
            {
              date: '2026-12-15',
              sleepMinutes: 440,
              hrvSdnnMs: 60,
              restingHeartRateBpm: 56,
              stepCount: 8000,
            },
          ],
        },
        store,
        new Date('2026-12-16T12:00:00Z'),
        { IOS_SENSOR_PACK: 'on' }
      );
      fake.docs.set('bogle_users/u_erasing', { erasing: true });

      let statusCode = 0;
      let payload = '';
      const req = { url: '/api/jobs/passive-sync' } as IncomingMessage;
      const res = {
        writeHead: (code: number) => {
          statusCode = code;
        },
        end: (body: string) => {
          payload = body;
        },
      } as unknown as ServerResponse;

      await handlePassiveSyncJob(req, res);
      expect(statusCode).toBe(200);
      expect(JSON.parse(payload)).toMatchObject({
        success: true,
        job: 'passive-sync',
        checked: 1,
        encoded: 1,
      });

      const stored = fake.docs.get(
        `bogle_users/u_w7/${W7_SUMMARY_COLLECTION}/${SENSOR_FM_LATEST_DOC_ID}`
      );
      expect(stored?.windowDays).toBe(2);
      expect(String(stored?.coachingContextLine)).toContain('[SENSOR_FM 2d]');

      const loadedLine = await loadSensorFMCoachingContext('u_w7', { SENSOR_FM_ENCODER: 'on' });
      expect(loadedLine).toBe(stored?.coachingContextLine);
      expect(
        fake.docs.get(`bogle_users/u_erasing/${W7_SUMMARY_COLLECTION}/${SENSOR_FM_LATEST_DOC_ID}`)
      ).toBeUndefined();
    } finally {
      if (prevFm === undefined) delete process.env.SENSOR_FM_ENCODER;
      else process.env.SENSOR_FM_ENCODER = prevFm;
    }
  });

  it('writes no summary back when the person disconnects between the job reading them and writing', async () => {
    process.env.SENSOR_FM_ENCODER = 'on';
    const fake = createFakeFirestore();
    dbState.current = fake.db;
    try {
      const store = createFirestoreW7Store(fake.db);
      await ingestW7DailyTotals('u_w7', { dailyTotals: [DAY] }, store, NOW, ON);
      // The job has already read them as connected; the disconnect lands before its write.
      fake.hooks.beforeTransaction = async () => {
        fake.hooks.beforeTransaction = async () => {};
        expect(await disconnectAndPurgeW7Health('u_w7', store)).toMatchObject({
          status: 'purged',
          remaining: 0,
        });
      };
      expect(await runJob()).toMatchObject({ checked: 1, encoded: 0 });
      expect(healthLeft(fake.docs, 'u_w7')).toEqual([]);
      expect(fake.docs.get(`${IOS_SENSOR_SYNC_STATE_COLLECTION}/u_w7`)?.connected).toBe(false);
      expect(await runJob()).toMatchObject({ checked: 0, encoded: 0 });
    } finally {
      delete process.env.SENSOR_FM_ENCODER;
    }
  });

  it('after a disconnect, refuses every sync the person did not reconnect, and their reconnect clears the marker', async () => {
    const fake = createFakeFirestore();
    const store = createFirestoreW7Store(fake.db);
    await ingestW7DailyTotals('u_w7', { dailyTotals: [DAY] }, store, NOW, ON);
    await disconnectAndPurgeW7Health('u_w7', store);

    // A sync still running on the phone, or one that starts later, sends no reconnect.
    for (let i = 0; i < 2; i += 1) {
      // eslint-disable-next-line no-await-in-loop -- one sync after another
      const leftover = await ingestW7DailyTotals('u_w7', { dailyTotals: [DAY] }, store, NOW, ON);
      expect(leftover).toEqual({ status: 'disconnected', storedCount: 0, prunedCount: 0 });
    }
    expect(healthLeft(fake.docs, 'u_w7')).toEqual([]);
    expect(fake.docs.get(`${IOS_SENSOR_SYNC_STATE_COLLECTION}/u_w7`)?.connected).toBe(false);

    // Turning sharing back on in the app sends reconnect: true.
    const again = await ingestW7DailyTotals('u_w7', { dailyTotals: [DAY] }, store, NOW, ON, true);
    expect(again.status).toBe('ingested');
    expect(healthLeft(fake.docs, 'u_w7')).toHaveLength(1);
    const state = fake.docs.get(`${IOS_SENSOR_SYNC_STATE_COLLECTION}/u_w7`);
    expect(state?.connected).toBe(true);
    expect(state).not.toHaveProperty('disconnectedAt');

    // Once reconnected, ordinary syncs land again without the flag.
    const next = await ingestW7DailyTotals('u_w7', { dailyTotals: [DAY] }, store, NOW, ON);
    expect(next.status).toBe('ingested');
  });

  it('skips cleanly when SENSOR_FM_ENCODER is off', async () => {
    const prev = process.env.SENSOR_FM_ENCODER;
    process.env.SENSOR_FM_ENCODER = 'off';
    let statusCode = 0;
    let payload = '';
    const req = { url: '/api/jobs/passive-sync' } as IncomingMessage;
    const res = {
      writeHead: (code: number) => {
        statusCode = code;
      },
      end: (body: string) => {
        payload = body;
      },
    } as unknown as ServerResponse;
    try {
      await handlePassiveSyncJob(req, res);
      expect(statusCode).toBe(200);
      expect(JSON.parse(payload)).toMatchObject({ success: true, skipped: 'flag_off' });
    } finally {
      if (prev === undefined) delete process.env.SENSOR_FM_ENCODER;
      else process.env.SENSOR_FM_ENCODER = prev;
    }
  });
});
