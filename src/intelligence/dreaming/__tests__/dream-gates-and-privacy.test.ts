/**
 * Safety gates, idempotency, flag-off no-op, and concurrent forget-generation bump tests
 * for the Dreaming Engine (PR 5.1).
 *
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit, 555-0142, sam.rivera@example.com).
 */

import { describe, expect, it, vi } from 'vitest';
import { fakeFirestore } from '../../../services/stores/__tests__/fake-firestore.js';
import {
  deriveDreamRunId,
  dreamingEnabled,
  executeMicroDream,
  executeNightlyDream,
  executeWeeklyDream,
  firestoreDreamRunsStore,
  runDreamCadence,
  type DreamRunsStore,
} from '../index.js';
import {
  BASE_SAFETY,
  FLAG_OFF,
  FLAG_ON,
  UID_SAM,
  createMicroPort,
  createNightlyPort,
  createSafetyPort,
  createWeeklyPort,
  makeClaim,
} from './dream-test-fixtures.js';

function liveRunsStore() {
  const fake = fakeFirestore();
  fake.docs.set(`bogle_users/${UID_SAM}`, { displayName: 'Sam Rivera' });
  return { ...fake, runsStore: firestoreDreamRunsStore(fake.db) };
}

describe('FERNI_DREAMING=off strict zero-read/zero-write no-op', () => {
  it('defaults to off and performs zero reads/writes across runner and all 3 cadences', async () => {
    expect(dreamingEnabled({})).toBe(false);
    expect(dreamingEnabled(FLAG_OFF)).toBe(false);
    expect(dreamingEnabled(FLAG_ON)).toBe(true);

    const spyRunsStore: DreamRunsStore = {
      getById: vi.fn(),
      listRecent: vi.fn(),
      runTransaction: vi.fn(),
    };
    const safetyPort = createSafetyPort();
    const microPort = createMicroPort({
      callId: 'call_1',
      endedAtIso: '2026-12-09T10:00:00.000Z',
      claims: [],
      hyperedges: [],
    });
    const nightlyPort = createNightlyPort({ episodes: [], activeClaims: [] });
    const weeklyPort = createWeeklyPort({ episodes: [], goals: [], openLabelCandidates: [] });

    expect(
      await runDreamCadence(
        { runsStore: spyRunsStore, safetyPort, microPort },
        { cadence: 'micro', userId: UID_SAM, callId: 'call_1', periodKey: 'micro:call_1' },
        { env: FLAG_OFF }
      )
    ).toEqual({ executed: false, status: 'skipped', skipReason: 'flag_off', runRecord: null });

    expect(
      await executeMicroDream(microPort, {
        userId: UID_SAM,
        callId: 'call_1',
        periodKey: 'micro:call_1',
        forgetGeneration: 1,
        now: new Date('2026-12-09T10:00:00.000Z'),
        env: FLAG_OFF,
      })
    ).toEqual({ ok: false, skipReason: 'flag_off' });

    expect(
      await executeNightlyDream(nightlyPort, {
        userId: UID_SAM,
        periodKey: 'nightly:2026-12-09',
        forgetGeneration: 1,
        callerTimeZone: 'America/New_York',
        forceWindow: true,
        now: new Date('2026-12-09T07:30:00.000Z'),
        env: FLAG_OFF,
      })
    ).toEqual({ ok: false, skipReason: 'flag_off' });

    expect(
      await executeWeeklyDream(weeklyPort, {
        userId: UID_SAM,
        periodKey: 'weekly:2026-W50',
        forgetGeneration: 1,
        now: new Date('2026-12-09T08:00:00.000Z'),
        env: FLAG_OFF,
      })
    ).toEqual({ ok: false, skipReason: 'flag_off' });

    expect(spyRunsStore.getById).not.toHaveBeenCalled();
    expect(spyRunsStore.runTransaction).not.toHaveBeenCalled();
    expect(safetyPort.readSafetyState).not.toHaveBeenCalled();
    expect(microPort.loadCallReplay).not.toHaveBeenCalled();
    expect(nightlyPort.loadNightlyInputs).not.toHaveBeenCalled();
    expect(weeklyPort.loadWeeklyInputs).not.toHaveBeenCalled();
  });
});

describe('Idempotency & fail-closed safety gates', () => {
  it('skips duplicate completed periodKey with zero writes on Cloud Scheduler retries', async () => {
    const { runsStore, stats } = liveRunsStore();
    const safetyPort = createSafetyPort();
    const microPort = createMicroPort({
      callId: 'call_dup_1',
      endedAtIso: '2026-12-09T10:00:00.000Z',
      claims: [makeClaim({ id: 'clm_1' })],
      hyperedges: [],
    });

    const first = await runDreamCadence(
      { runsStore, safetyPort, microPort },
      { cadence: 'micro', userId: UID_SAM, callId: 'call_dup_1', periodKey: 'micro:call_dup_1' },
      { env: FLAG_ON, now: () => new Date('2026-12-09T10:03:00.000Z') }
    );
    expect(first.status).toBe('completed');
    const writesAfterFirst = stats.writes;

    const retry = await runDreamCadence(
      { runsStore, safetyPort, microPort },
      { cadence: 'micro', userId: UID_SAM, callId: 'call_dup_1', periodKey: 'micro:call_dup_1' },
      { env: FLAG_ON, now: () => new Date('2026-12-09T10:05:00.000Z') }
    );
    expect(retry.status).toBe('skipped');
    if (retry.status === 'skipped') {
      expect(retry.skipReason).toBe('duplicate_period');
      expect(retry.runRecord?.status).toBe('completed');
    }
    expect(stats.writes).toBe(writesAfterFirst);
    expect(microPort.loadCallReplay).toHaveBeenCalledTimes(1);
  });

  it('blocks fail-closed on crisis_active, minor_care_hold, user_opted_out, and unreadable safety state', async () => {
    const cases: ReadonlyArray<{
      readonly label: string;
      readonly safety: Parameters<typeof createSafetyPort>[0];
      readonly expectedReason: string;
    }> = [
      { label: 'crisis', safety: { isCrisisActive: true }, expectedReason: 'crisis_active' },
      { label: 'minor', safety: { isMinorHoldActive: true }, expectedReason: 'minor_care_hold' },
      { label: 'optout', safety: { isUserOptedOut: true }, expectedReason: 'user_opted_out' },
      {
        label: 'unreadable_fg',
        safety: { forgetGeneration: null },
        expectedReason: 'forgotten_unreadable',
      },
      {
        label: 'throws',
        safety: async () => {
          throw new Error('SENTINEL_SAFETY_ERR_SAM_RIVERA_555_0142');
        },
        expectedReason: 'safety_unreadable',
      },
    ];

    for (const c of cases) {
      const { runsStore, docs } = liveRunsStore();
      const safetyPort = createSafetyPort(c.safety);
      const microPort = createMicroPort({
        callId: `call_${c.label}`,
        endedAtIso: '2026-12-09T10:00:00.000Z',
        claims: [],
        hyperedges: [],
      });
      const periodKey = `micro:call_${c.label}`;

      const res = await runDreamCadence(
        { runsStore, safetyPort, microPort },
        { cadence: 'micro', userId: UID_SAM, callId: `call_${c.label}`, periodKey },
        { env: FLAG_ON, now: () => new Date('2026-12-09T10:03:00.000Z') }
      );
      expect(res.status, c.label).toBe('skipped');
      if (res.status === 'skipped') expect(res.skipReason, c.label).toBe(c.expectedReason);
      expect(microPort.loadCallReplay, c.label).not.toHaveBeenCalled();

      const runId = deriveDreamRunId('micro', UID_SAM, periodKey);
      expect(docs.get(`bogle_users/${UID_SAM}/dream_runs/${runId}`), c.label).toMatchObject({
        status: 'skipped',
        skipReason: c.expectedReason,
      });
    }
  });

  it('aborts with zero cadence writes on concurrent mid-dream forgetGeneration bump and erased/non-member users', async () => {
    const { runsStore, stats } = liveRunsStore();
    expect(
      await runDreamCadence(
        {
          runsStore,
          safetyPort: createSafetyPort(),
          microPort: createMicroPort({
            callId: 'c1',
            endedAtIso: '2026-12-09T10:00:00.000Z',
            claims: [],
            hyperedges: [],
          }),
        },
        { cadence: 'micro', userId: 'anon:guest', callId: 'c1', periodKey: 'micro:c1' },
        { env: FLAG_ON }
      )
    ).toEqual({ executed: false, status: 'skipped', skipReason: 'not_member', runRecord: null });

    expect(
      await runDreamCadence(
        {
          runsStore,
          safetyPort: createSafetyPort({ isAccountErased: true }),
          microPort: createMicroPort({
            callId: 'c2',
            endedAtIso: '2026-12-09T10:00:00.000Z',
            claims: [],
            hyperedges: [],
          }),
        },
        { cadence: 'micro', userId: UID_SAM, callId: 'c2', periodKey: 'micro:c2' },
        { env: FLAG_ON }
      )
    ).toEqual({ executed: false, status: 'skipped', skipReason: 'erased', runRecord: null });
    expect(stats.writes).toBe(0);

    let reads = 0;
    const safetyPort = createSafetyPort(async () => {
      reads++;
      return { ...BASE_SAFETY, forgetGeneration: reads === 1 ? 5 : 6 };
    });
    const microPort = createMicroPort({
      callId: 'call_bump',
      endedAtIso: '2026-12-09T10:00:00.000Z',
      claims: [makeClaim({ id: 'clm_b', objectEntityId: 'ent_mia' })],
      hyperedges: [],
    });

    const concurrent = await runDreamCadence(
      { runsStore, safetyPort, microPort },
      {
        cadence: 'micro',
        userId: UID_SAM,
        callId: 'call_bump',
        periodKey: 'micro:call_bump',
        expectedForgetGeneration: 5,
      },
      { env: FLAG_ON, now: () => new Date('2026-12-09T10:03:00.000Z') }
    );
    expect(concurrent.status).toBe('skipped');
    if (concurrent.status === 'skipped')
      expect(concurrent.skipReason).toBe('forgotten_generation_bumped');
    expect(microPort.applyEntityEdgeLinks).not.toHaveBeenCalled();
    expect(microPort.emitEgoV2Patch).not.toHaveBeenCalled();
  });
});
