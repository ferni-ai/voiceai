/**
 * Per-module module-load logger spy privacy test for the Dreaming Engine (PR 5.1).
 *
 * Captures `createLogger` instances at module load time BEFORE Vitest `clearMocks` can wipe
 * calls, asserting >=1 spy hit for every logger-bearing module AND zero PII leaks across all
 * logs and persisted `dream_runs` documents.
 *
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit, 555-0142, sam.rivera@example.com).
 */

import { describe, expect, it, vi } from 'vitest';
import { fakeFirestore } from '../../../services/stores/__tests__/fake-firestore.js';

interface LoggerSpy {
  readonly module: string;
  readonly debug: ReturnType<typeof vi.fn>;
  readonly info: ReturnType<typeof vi.fn>;
  readonly warn: ReturnType<typeof vi.fn>;
  readonly error: ReturnType<typeof vi.fn>;
}

const capturedLoggers = vi.hoisted(() => {
  const instances: LoggerSpy[] = [];
  const createLoggerSpy = vi.fn((opts?: { module?: string } | string) => {
    const mod = typeof opts === 'string' ? opts : (opts?.module ?? 'unknown');
    const inst: LoggerSpy = {
      module: mod,
      debug: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    };
    instances.push(inst);
    return inst;
  });
  return { instances, createLoggerSpy };
});

vi.mock('../../../utils/safe-logger.js', () => ({
  createLogger: capturedLoggers.createLoggerSpy,
}));

import { deriveDreamRunId, firestoreDreamRunsStore, runDreamCadence } from '../index.js';
import {
  FLAG_ON,
  UID_SAM,
  createMicroPort,
  createNightlyPort,
  createSafetyPort,
  createWeeklyPort,
  makeClaim,
  makeEpisode,
} from './dream-test-fixtures.js';

// Snapshot captured at module load time BEFORE Vitest clearMocks can wipe mock calls.
const MODULE_LOAD_LOGGER_SNAPSHOT = {
  createLoggerCallCount: capturedLoggers.createLoggerSpy.mock.calls.length,
  registeredModules: capturedLoggers.instances.map((l) => l.module),
  instances: [...capturedLoggers.instances],
};

describe('Per-module logger spy privacy snapshot (PR 5.1)', () => {
  it('records >=1 spy hit per logger-bearing module and emits zero PII across all logs and dream_runs', async () => {
    const fake = fakeFirestore();
    fake.docs.set(`bogle_users/${UID_SAM}`, { displayName: 'Sam Rivera' });
    const runsStore = firestoreDreamRunsStore(fake.db);
    const safetyPort = createSafetyPort();

    const microPort = createMicroPort({
      callId: 'call_log_1',
      endedAtIso: '2026-12-09T10:00:00.000Z',
      claims: [makeClaim({ id: 'clm_log_1' })],
      hyperedges: [],
    });
    const nightlyPort = createNightlyPort({
      episodes: [makeEpisode({ id: 'ep_log_1' })],
      activeClaims: [],
    });
    const weeklyPort = createWeeklyPort({
      episodes: [makeEpisode({ id: 'ep_log_2' })],
      goals: [],
      openLabelCandidates: [],
    });

    await runDreamCadence(
      { runsStore, safetyPort, microPort },
      { cadence: 'micro', userId: UID_SAM, callId: 'call_log_1', periodKey: 'micro:call_log_1' },
      { env: FLAG_ON, now: () => new Date('2026-12-09T10:03:00.000Z') }
    );
    await runDreamCadence(
      { runsStore, safetyPort, nightlyPort },
      {
        cadence: 'nightly',
        userId: UID_SAM,
        periodKey: 'nightly:2026-12-09',
        callerTimeZone: 'America/New_York',
        forceWindow: true,
      },
      { env: FLAG_ON, now: () => new Date('2026-12-09T07:30:00.000Z') }
    );
    await runDreamCadence(
      { runsStore, safetyPort, weeklyPort },
      { cadence: 'weekly', userId: UID_SAM, periodKey: 'weekly:2026-W50' },
      { env: FLAG_ON, now: () => new Date('2026-12-09T08:00:00.000Z') }
    );

    // Trigger dream-gates warn log on throwing safety port
    const throwingSafety = createSafetyPort(async () => {
      throw new Error('SENTINEL_SAFETY_ERR_SAM_RIVERA_555_0142');
    });
    await runDreamCadence(
      { runsStore, safetyPort: throwingSafety, microPort },
      {
        cadence: 'micro',
        userId: UID_SAM,
        callId: 'call_gate_warn',
        periodKey: 'micro:call_gate_warn',
      },
      { env: FLAG_ON, now: () => new Date('2026-12-09T10:30:00.000Z') }
    );

    // Trigger dream-runs-store warn log on corrupt document containing PII sentinels
    const corruptId = deriveDreamRunId('micro', UID_SAM, 'micro:call_corrupt');
    fake.docs.set(`bogle_users/${UID_SAM}/dream_runs/${corruptId}`, {
      summary: 'SENTINEL_CORRUPT_SAM_RIVERA_BISCUIT',
      transcript: 'SENTINEL_TRANSCRIPT_555_0142',
    });
    expect(await runsStore.getById(UID_SAM, corruptId)).toBeNull();

    // Trigger dream-runner error log with PII in error.message (only errorName may be stored/logged)
    const failingMicro = {
      ...microPort,
      loadCallReplay: vi.fn(async () => {
        throw new TypeError('SENTINEL_ERR_SAM_RIVERA_EXAMPLE_COM_555_0142');
      }),
    };
    const failed = await runDreamCadence(
      { runsStore, safetyPort, microPort: failingMicro },
      { cadence: 'micro', userId: UID_SAM, callId: 'call_fail_1', periodKey: 'micro:call_fail_1' },
      { env: FLAG_ON, now: () => new Date('2026-12-09T11:00:00.000Z') }
    );
    expect(failed.status).toBe('failed');
    if (failed.status === 'failed') {
      expect(failed.errorName).toBe('TypeError');
      expect(JSON.stringify(failed.runRecord)).not.toContain('SENTINEL_ERR');
    }

    const expectedModules = [
      'dream-gates',
      'micro-dream',
      'nightly-dream',
      'weekly-dream',
      'dream-runner',
      'dream-runs-store',
    ];
    expect(MODULE_LOAD_LOGGER_SNAPSHOT.createLoggerCallCount).toBeGreaterThanOrEqual(
      expectedModules.length
    );
    expect(MODULE_LOAD_LOGGER_SNAPSHOT.registeredModules).toEqual(
      expect.arrayContaining(expectedModules)
    );

    for (const mod of expectedModules) {
      const inst = MODULE_LOAD_LOGGER_SNAPSHOT.instances.find((i) => i.module === mod);
      expect(inst, `logger for ${mod}`).toBeDefined();
      const hits =
        (inst?.debug.mock.calls.length ?? 0) +
        (inst?.info.mock.calls.length ?? 0) +
        (inst?.warn.mock.calls.length ?? 0) +
        (inst?.error.mock.calls.length ?? 0);
      expect(hits, `>=1 log spy hit for ${mod}`).toBeGreaterThanOrEqual(1);
    }

    const serializedLogs = JSON.stringify(
      MODULE_LOAD_LOGGER_SNAPSHOT.instances.flatMap((inst) => [
        ...inst.debug.mock.calls,
        ...inst.info.mock.calls,
        ...inst.warn.mock.calls,
        ...inst.error.mock.calls,
      ])
    );
    for (const sentinel of [
      'SENTINEL_SAFETY_ERR_SAM_RIVERA_555_0142',
      'SENTINEL_CORRUPT_SAM_RIVERA_BISCUIT',
      'SENTINEL_TRANSCRIPT_555_0142',
      'SENTINEL_ERR_SAM_RIVERA_EXAMPLE_COM_555_0142',
      'Sam Rivera',
      'Biscuit',
      '555-0142',
      'example.com',
    ]) {
      expect(serializedLogs).not.toContain(sentinel);
    }
  });
});
