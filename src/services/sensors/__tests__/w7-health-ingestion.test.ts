import { beforeEach, describe, expect, it, vi } from 'vitest';

const capturedLogs = vi.hoisted(
  () => [] as Array<{ module: string; level: string; args: unknown[] }>
);

vi.mock('../../../utils/safe-logger.js', () => ({
  createLogger: (bindings: Record<string, unknown> = {}) => {
    const mod = typeof bindings.module === 'string' ? bindings.module : 'unknown';
    const record =
      (level: string) =>
      (...args: unknown[]) => {
        capturedLogs.push({ module: mod, level, args });
      };
    return {
      debug: record('debug'),
      info: record('info'),
      warn: record('warn'),
      error: record('error'),
      child: () => ({
        debug: record('debug'),
        info: record('info'),
        warn: record('warn'),
        error: record('error'),
      }),
    };
  },
}));

import {
  IOS_SENSOR_SYNC_STATE_COLLECTION,
  W7_MAX_WINDOW_DAYS,
  W7_SUMMARY_COLLECTION,
  disconnectAndPurgeW7Health,
  ingestW7DailyTotals,
  validateEphemeralEvents,
  validateHashedContactLookup,
  validatePlaceArrivalCue,
  validateW7DailyBatch,
  type W7DailyTotal,
  type W7HealthStore,
} from '../index.js';
import { OWNED_ELSEWHERE as ERASURE_OWNED_ELSEWHERE } from '../../platform/user-stores.js';
import { OWNED_ELSEWHERE as EXPORT_OWNED_ELSEWHERE } from '../../platform/user-records-owned-elsewhere.js';
import { EXPORTED_STORES } from '../../platform/user-records-export.js';

function createMemoryW7Store(): W7HealthStore & {
  rows: Map<string, Map<string, W7DailyTotal>>;
  syncedUsers: Set<string>;
} {
  const rows = new Map<string, Map<string, W7DailyTotal>>();
  const syncedUsers = new Set<string>();
  return {
    rows,
    syncedUsers,
    async upsertDailyTotals(userId, summaries) {
      const userRows = rows.get(userId) ?? new Map<string, W7DailyTotal>();
      for (const s of summaries) userRows.set(s.date, s);
      rows.set(userId, userRows);
      syncedUsers.add(userId);
      return true;
    },
    async pruneBeforeDate(userId, cutoffDate) {
      const userRows = rows.get(userId);
      if (!userRows) return 0;
      let deleted = 0;
      for (const date of [...userRows.keys()]) {
        if (date < cutoffDate) {
          userRows.delete(date);
          deleted += 1;
        }
      }
      return deleted;
    },
    async purgeAllForUser(userId) {
      const userRows = rows.get(userId);
      const count = userRows?.size ?? 0;
      rows.delete(userId);
      syncedUsers.delete(userId);
      return { deletedSummaries: count, remaining: rows.get(userId)?.size ?? 0 };
    },
  };
}

const FIXED_NOW = new Date('2026-12-09T18:00:00.000Z');
const FLAG_ON: NodeJS.ProcessEnv = { IOS_SENSOR_PACK: '1' };
const FLAG_OFF: NodeJS.ProcessEnv = {};

describe('W7 iOS Sensor Pack ingestion guard and privacy invariants', () => {
  beforeEach(() => {
    capturedLogs.length = 0;
  });

  it('keeps flag-off behavior byte-identical (no-op when IOS_SENSOR_PACK is off)', async () => {
    const store = createMemoryW7Store();
    const res = await ingestW7DailyTotals(
      'user-sam-rivera',
      { dailyTotals: [{ date: '2026-12-09', stepCount: 8420 }] },
      store,
      FIXED_NOW,
      FLAG_OFF
    );
    expect(res).toEqual({ status: 'disabled', storedCount: 0, prunedCount: 0 });
    expect(store.rows.size).toBe(0);

    expect(
      validatePlaceArrivalCue({ place: 'home', arrivedAtIso: '2026-12-09T17:00:00Z' }, FLAG_OFF)
    ).toEqual({
      ok: false,
      code: 'disabled',
    });
  });

  it('rejects raw HealthKit sample payloads and unallowlisted biometric fields under W7', async () => {
    const store = createMemoryW7Store();
    const rawSamplePayloads = [
      {
        samples: [
          { type: 'HKQuantityTypeIdentifierHeartRate', bpm: 74, startDate: '2026-12-09T12:00:01Z' },
        ],
        dailyTotals: [{ date: '2026-12-09', stepCount: 5000 }],
      },
      {
        dailyTotals: [{ date: '2026-12-09', stepCount: 5000, heartRateSamples: [72, 74, 76] }],
      },
      {
        dailyTotals: [{ date: '2026-12-09', ecgWaveform: [0.1, 0.2, 0.3] }],
      },
      {
        dailyTotals: [{ date: '2026-12-09', startDate: '2026-12-09T00:00:00Z', stepCount: 4000 }],
      },
    ];

    for (const badPayload of rawSamplePayloads) {
      const result = await ingestW7DailyTotals(
        'user-sam-rivera',
        badPayload,
        store,
        FIXED_NOW,
        FLAG_ON
      );
      expect(result.status).toBe('rejected');
      expect(result.code).toBe('raw_sample_rejected');
      expect(result.storedCount).toBe(0);
    }
    expect(store.rows.size).toBe(0);
  });

  it('rejects dates older than the rolling 35-day W7 window', () => {
    const tooOld = validateW7DailyBatch(
      { dailyTotals: [{ date: '2026-10-01', stepCount: 6500 }] },
      FIXED_NOW
    );
    expect(tooOld.ok).toBe(false);
    if (!tooOld.ok) expect(tooOld.code).toBe('window_exceeded');
    expect(W7_MAX_WINDOW_DAYS).toBe(35);
  });

  it('ingests valid W7 daily totals, prunes expired entries, and purges 100% on disconnect', async () => {
    const store = createMemoryW7Store();
    await store.upsertDailyTotals(
      'user-sam-rivera',
      [{ date: '2026-10-20', stepCount: 3200 }],
      FIXED_NOW.toISOString(),
      FIXED_NOW.toISOString()
    );

    const ingest = await ingestW7DailyTotals(
      'user-sam-rivera',
      {
        dailyTotals: [
          { date: '2026-12-08', stepCount: 9120, sleepMinutes: 445, restingHeartRateBpm: 58 },
          { date: '2026-12-09', stepCount: 7340, activeEnergyKcal: 510, mindfulMinutes: 15 },
        ],
      },
      store,
      FIXED_NOW,
      FLAG_ON
    );
    expect(ingest).toEqual({ status: 'ingested', storedCount: 2, prunedCount: 1 });
    expect(store.rows.get('user-sam-rivera')?.size).toBe(2);

    const purge = await disconnectAndPurgeW7Health('user-sam-rivera', store);
    expect(purge).toEqual({ status: 'purged', deletedSummaries: 2, remaining: 0 });
    expect(store.rows.has('user-sam-rivera')).toBe(false);
    expect(store.syncedUsers.has('user-sam-rivera')).toBe(false);
  });

  it('purges every stored day on disconnect after IOS_SENSOR_PACK is turned off', async () => {
    const store = createMemoryW7Store();
    await ingestW7DailyTotals(
      'user-sam-rivera',
      { dailyTotals: [{ date: '2026-12-08', stepCount: 9120, sleepMinutes: 445 }] },
      store,
      FIXED_NOW,
      FLAG_ON
    );
    expect(store.rows.get('user-sam-rivera')?.size).toBe(1);

    const purge = await disconnectAndPurgeW7Health('user-sam-rivera', store);
    expect(purge).toEqual({ status: 'purged', deletedSummaries: 1, remaining: 0 });
    expect(store.rows.has('user-sam-rivera')).toBe(false);
    expect(store.syncedUsers.has('user-sam-rivera')).toBe(false);
  });

  it('answers partial, not purged, when a day is still there after the delete', async () => {
    const store = createMemoryW7Store();
    const leaky: W7HealthStore = {
      ...store,
      purgeAllForUser: async () => ({ deletedSummaries: 2, remaining: 1 }),
    };
    expect(await disconnectAndPurgeW7Health('user-sam-rivera', leaky)).toEqual({
      status: 'partial',
      deletedSummaries: 2,
      remaining: 1,
    });
  });

  it('registers W7 health summaries and sync state in GDPR erasure and export catalogs', () => {
    expect(EXPORTED_STORES.bogle_users).toContain(W7_SUMMARY_COLLECTION);
    expect(ERASURE_OWNED_ELSEWHERE).toContainEqual({
      collection: IOS_SENSOR_SYNC_STATE_COLLECTION,
      doc: 'uid',
    });
    expect(EXPORT_OWNED_ELSEWHERE).toContainEqual({
      collection: IOS_SENSOR_SYNC_STATE_COLLECTION,
      doc: 'uid',
    });
  });

  it('validates R2 named-place geofences, hashed contacts, and ephemeral EventKit windows without PII', () => {
    const goodCue = validatePlaceArrivalCue(
      { place: 'gym', arrivedAtIso: '2026-12-09T17:30:00.000Z' },
      FLAG_ON
    );
    expect(goodCue).toEqual({
      ok: true,
      cue: {
        event: 'place_arrival',
        place: 'gym',
        arrivedAtIso: '2026-12-09T17:30:00.000Z',
        routingTarget: 'R2',
      },
    });

    const rawGps = validatePlaceArrivalCue(
      {
        place: 'home',
        arrivedAtIso: '2026-12-09T17:30:00.000Z',
        latitude: 40.7128,
        longitude: -74.006,
      },
      FLAG_ON
    );
    expect(rawGps).toEqual({ ok: false, code: 'raw_coordinates_rejected' });

    const validHash = `urn:ferni:contact:sha256:${'a'.repeat(64)}`;
    expect(
      validateHashedContactLookup({ contactUri: validHash, relationshipHint: 'friend' }, FLAG_ON)
    ).toEqual({
      ok: true,
      lookup: { contactUri: validHash, relationshipHint: 'friend' },
    });
    expect(
      validateHashedContactLookup(
        { email: 'sam.rivera@example.com', phone: '+1-555-0142' },
        FLAG_ON
      )
    ).toEqual({
      ok: false,
      code: 'raw_contact_pii_rejected',
    });

    const ephemeral = validateEphemeralEvents(
      {
        events: [
          {
            startsAtIso: '2026-12-09T19:00:00.000Z',
            endsAtIso: '2026-12-09T20:00:00.000Z',
            busy: true,
          },
        ],
      },
      FLAG_ON
    );
    expect(ephemeral.ok).toBe(true);
    expect(validateEphemeralEvents({ persist: true, events: [] }, FLAG_ON)).toEqual({
      ok: false,
      code: 'ephemeral_only_violation',
    });
  });

  it('emits >= 1 structured log entry for w7-health-ingestion with zero PII leakage', async () => {
    const store = createMemoryW7Store();
    await ingestW7DailyTotals(
      'Sam Rivera <sam.rivera@example.com> +1-555-0142',
      { dailyTotals: [{ date: '2026-12-09', stepCount: 6100 }] },
      store,
      FIXED_NOW,
      FLAG_ON
    );
    validateHashedContactLookup(
      { fullName: 'Sam Rivera', email: 'sam.rivera@example.com', phone: '+1-555-0142' },
      FLAG_ON
    );

    for (const mod of ['w7-health-ingestion', 'ios-sensor-validators']) {
      const moduleHits = capturedLogs.filter((entry) => entry.module === mod);
      expect(moduleHits.length).toBeGreaterThanOrEqual(1);
      const serialized = JSON.stringify(moduleHits);
      for (const piiToken of [
        'Sam Rivera',
        'sam.rivera@example.com',
        '555-0142',
        'Mia',
        'Biscuit',
      ]) {
        expect(serialized).not.toContain(piiToken);
      }
    }
  });
});
