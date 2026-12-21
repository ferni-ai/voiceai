import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runNightlyCalibrationForUser } from '../calibration-runner.js';
import { runNightlyCalibrationBatch } from '../nightly-calibration.js';
import {
  createFakeFirestore,
  HOUR_MS,
  isoHoursBefore,
  seedEligibleUser,
  TEST_NOW,
} from './fake-calibration-firestore.js';

describe('runNightlyCalibrationForUser fail-closed safety & persistence', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('skips with zero Firestore reads when flag is off (default)', async () => {
    const fs = createFakeFirestore();
    seedEligibleUser(fs.store, 'user_ok_1');
    const res = await runNightlyCalibrationForUser('user_ok_1', {
      db: fs.db,
      env: {},
      now: TEST_NOW,
      held: async () => false,
    });
    expect(res).toEqual({ status: 'skipped', reason: 'flag_off' });
    expect(fs.reads).toEqual([]);
    expect(fs.writes).toEqual([]);
  });

  it('fails closed on null db, blank/invalid/PII userId, and explicit safetyHold', async () => {
    const fs = createFakeFirestore();
    const env = { SENTIENT_NIGHTLY_CALIBRATION: 'on' };
    const notHeld = async () => false;

    expect(
      await runNightlyCalibrationForUser('user_ok_1', { db: null, env, held: notHeld })
    ).toEqual({
      status: 'skipped',
      reason: 'db_unavailable',
    });
    const badIds = ['', '   ', '../admin', 'a/b', 'alice@example.com', '555-123-4567'];
    const badResults = await Promise.all(
      badIds.map((badId) => runNightlyCalibrationForUser(badId, { db: fs.db, env, held: notHeld }))
    );
    for (const r of badResults) {
      expect(r).toEqual({ status: 'skipped', reason: 'invalid_user_id' });
    }
    expect(
      await runNightlyCalibrationForUser('user_ok_1', {
        db: fs.db,
        env,
        safetyHold: true,
        held: notHeld,
      })
    ).toEqual({ status: 'skipped', reason: 'safety_hold' });
    expect(fs.reads).toEqual([]);
    expect(fs.writes).toEqual([]);
  });

  it('fails closed on minor hold (true or throwing reader)', async () => {
    const fs = createFakeFirestore();
    seedEligibleUser(fs.store, 'user_minor_1');
    const env = { SENTIENT_NIGHTLY_CALIBRATION: 'on' };

    expect(
      await runNightlyCalibrationForUser('user_minor_1', {
        db: fs.db,
        env,
        now: TEST_NOW,
        held: async () => true,
      })
    ).toEqual({ status: 'skipped', reason: 'minor_hold' });

    expect(
      await runNightlyCalibrationForUser('user_minor_1', {
        db: fs.db,
        env,
        now: TEST_NOW,
        held: async () => {
          throw new Error('hold store down');
        },
      })
    ).toEqual({ status: 'skipped', reason: 'minor_hold' });

    expect(fs.reads).toEqual([]);
    expect(fs.writes).toEqual([]);
  });

  it('fails closed when user had a recent crisis signal within quiet window', async () => {
    const fs = createFakeFirestore();
    seedEligibleUser(fs.store, 'user_quiet_1');
    fs.store.set('bogle_users/user_quiet_1/crisis_signals/sig_1', {
      timestamp: isoHoursBefore(24),
      signals: { severity: 7 },
      source: 'detector',
    });

    const res = await runNightlyCalibrationForUser('user_quiet_1', {
      db: fs.db,
      env: { SENTIENT_NIGHTLY_CALIBRATION: 'on' },
      now: TEST_NOW,
      held: async () => false,
    });
    expect(res).toEqual({ status: 'skipped', reason: 'crisis_quiet_window' });
    expect(
      fs.reads.some((r) => r.includes('ontology_predictions') || r.includes('life_outcomes'))
    ).toBe(false);
    expect(fs.writes).toEqual([]);
  });

  it('fails closed on erased user record', async () => {
    const fs = createFakeFirestore();
    fs.store.set('bogle_users/user_erased_1', { erasing: true });
    const res = await runNightlyCalibrationForUser('user_erased_1', {
      db: fs.db,
      env: { SENTIENT_NIGHTLY_CALIBRATION: 'on' },
      now: TEST_NOW,
      held: async () => false,
    });
    expect(res).toEqual({ status: 'skipped', reason: 'erased' });
    expect(fs.writes).toEqual([]);
  });

  it('persists compact zero-PII calibration snapshot and bounds history to 30 nightly docs', async () => {
    const fs = createFakeFirestore();
    seedEligibleUser(fs.store, 'user_happy_1');
    for (let i = 1; i <= 32; i++) {
      const day = String(i).padStart(2, '0');
      fs.store.set(`bogle_users/user_happy_1/sentient_calibration/nightly_2026-11-${day}`, {
        schemaVersion: 1,
        dayKey: `2026-11-${day}`,
      });
    }

    const res = await runNightlyCalibrationForUser('user_happy_1', {
      db: fs.db,
      env: { SENTIENT_NIGHTLY_CALIBRATION: 'on' },
      now: TEST_NOW,
      held: async () => false,
    });

    expect(res.status).toBe('calibrated');
    const latest = fs.store.get('bogle_users/user_happy_1/sentient_calibration/latest');
    const nightly = fs.store.get(
      'bogle_users/user_happy_1/sentient_calibration/nightly_2026-12-19'
    );
    expect(latest).toBeDefined();
    expect(nightly).toBeDefined();
    expect(latest?.schemaVersion).toBe(1);
    expect(latest?.dayKey).toBe('2026-12-19');
    expect(
      (latest?.overall as { sampleCount: number; brierScore: number } | undefined)?.sampleCount
    ).toBe(1);
    expect(
      (latest?.overall as { sampleCount: number; brierScore: number } | undefined)?.brierScore
    ).toBeCloseTo(0.04, 6);
    expect(JSON.stringify(latest)).not.toContain('Private summary text');
    expect(JSON.stringify(latest)).not.toContain('Private rationale text');
    expect(JSON.stringify(latest)).not.toContain('user_happy_1');
    expect(fs.deletes.length).toBe(3);
    expect(fs.deletes[0]).toContain('nightly_2026-11-01');
  });
});

describe('runNightlyCalibrationBatch isolation & memory-maintenance wiring', () => {
  beforeEach(() => vi.restoreAllMocks());
  afterEach(() => vi.unstubAllEnvs());

  it('isolates per-user errors so one failing user never aborts the batch', async () => {
    const fs = createFakeFirestore({ throwOnPath: 'user_bad_2/ontology_predictions' });
    seedEligibleUser(fs.store, 'user_good_1');
    seedEligibleUser(fs.store, 'user_bad_2');
    seedEligibleUser(fs.store, 'user_good_3');

    const batch = await runNightlyCalibrationBatch({
      db: fs.db,
      env: { SENTIENT_NIGHTLY_CALIBRATION: 'on' },
      now: TEST_NOW,
      userIds: ['user_good_1', 'user_bad_2', 'user_good_3'],
      held: async () => false,
    });

    expect(batch.status).toBe('ran');
    expect(batch.usersProcessed).toBe(3);
    expect(batch.usersCalibrated).toBe(2);
    expect(batch.usersFailed).toBe(1);
    expect(fs.store.has('bogle_users/user_good_1/sentient_calibration/latest')).toBe(true);
    expect(fs.store.has('bogle_users/user_good_3/sentient_calibration/latest')).toBe(true);
  });

  it('returns off with zero Firestore reads when flag is off in batch mode', async () => {
    const fs = createFakeFirestore();
    seedEligibleUser(fs.store, 'user_good_1');
    const batch = await runNightlyCalibrationBatch({
      db: fs.db,
      env: {},
      now: TEST_NOW,
      held: async () => false,
    });
    expect(batch.status).toBe('off');
    expect(batch.usersProcessed).toBe(0);
    expect(fs.reads).toEqual([]);
    expect(fs.writes).toEqual([]);
  });

  it('wires handleMemoryConsolidation cleanly for both flag off (0 extra reads) and flag on', async () => {
    const fs = createFakeFirestore();
    seedEligibleUser(fs.store, 'user_wired_1');
    fs.store.set('minor_care_holds/user_wired_1', {
      heldUntil: TEST_NOW.getTime() - HOUR_MS,
      v: 1,
    });

    vi.resetModules();
    vi.doMock('../../../utils/firestore-utils.js', async (orig) => ({
      ...(await orig<object>()),
      getFirestoreDb: () => fs.db,
    }));
    vi.doMock('../../../tasks/scheduled/memory-jobs.js', () => ({
      MemoryConsolidationJob: class {
        async run() {
          return {
            memoriesAnalyzed: 0,
            groupsConsolidated: 0,
            memoriesCompressed: 0,
            bytesRecovered: 0,
            usersProcessed: 0,
            usersVisited: 0,
            budgetExhausted: false,
            passComplete: true,
          };
        }
      },
    }));

    const { handleMemoryConsolidation } =
      await import('../../../api/scheduled-jobs/memory-maintenance-jobs.js');

    vi.stubEnv('SENTIENT_NIGHTLY_CALIBRATION', 'off');
    let offBody = '';
    const resOff = {
      writeHead: vi.fn(),
      end: vi.fn((c: string) => {
        offBody = c;
      }),
    };
    await handleMemoryConsolidation(resOff as never);
    expect(resOff.writeHead).toHaveBeenCalledWith(200, expect.anything());
    expect(JSON.parse(offBody)).not.toHaveProperty('sentientCalibration');
    expect(fs.reads).toEqual([]);
    expect(fs.writes).toEqual([]);

    vi.stubEnv('SENTIENT_NIGHTLY_CALIBRATION', 'on');
    let onBody = '';
    const resOn = {
      writeHead: vi.fn(),
      end: vi.fn((c: string) => {
        onBody = c;
      }),
    };
    await handleMemoryConsolidation(resOn as never);
    expect(resOn.writeHead).toHaveBeenCalledWith(200, expect.anything());
    const parsedOn = JSON.parse(onBody) as {
      sentientCalibration?: { status: string; usersCalibrated: number };
    };
    expect(parsedOn.sentientCalibration?.status).toBe('ran');
    expect(parsedOn.sentientCalibration?.usersCalibrated).toBe(1);
    expect(fs.store.has('bogle_users/user_wired_1/sentient_calibration/latest')).toBe(true);
  });
});
