/**
 * Unified 3-cadence Dreaming Engine orchestrator (`micro`, `nightly`, `weekly`).
 *
 * Enforces: (1) `FERNI_DREAMING` flag check FIRST (off -> zero-read/zero-write no-op),
 * (2) member ID & periodKey validation, (3) idempotency (`cadence + uid + periodKey`),
 * (4) fail-closed safety & concurrent forget-generation gates, and (5) zero-PII
 * `DreamRunRecord` persistence under `bogle_users/{uid}/dream_runs/{runId}`.
 *
 * Pure orchestration module: zero Firestore or vendor SDK imports.
 *
 * @module intelligence/dreaming/dream-runner
 */

import type { Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import {
  EMPTY_DREAM_COUNTS,
  deriveDreamRunId,
  isValidPeriodKey,
  sanitizeErrorName,
  type DreamRunRecord,
  type DreamSkipReason,
} from './domain/dream-types.js';
import {
  checkDreamIdempotency,
  dreamingEnabled,
  evaluateSafetyGate,
  isValidDreamMemberId,
} from './dream-gates.js';
import { buildDreamRunRecord, persistDreamRunRecord } from './dream-record-ops.js';
import { executeMicroDream, type CadenceExecutionResult } from './micro-dream.js';
import { executeNightlyDream } from './nightly-dream.js';
import type {
  DreamRunsStore,
  DreamSafetyPort,
  MicroDreamPort,
  NightlyDreamPort,
  WeeklyDreamPort,
} from './ports/dream-ports.js';
import { executeWeeklyDream } from './weekly-dream.js';

const log = createLogger({ module: 'dream-runner' });

export interface DreamRunnerDeps {
  readonly runsStore: DreamRunsStore;
  readonly safetyPort: DreamSafetyPort;
  readonly microPort?: MicroDreamPort;
  readonly nightlyPort?: NightlyDreamPort;
  readonly weeklyPort?: WeeklyDreamPort;
}

export type DreamRunRequest =
  | {
      readonly cadence: 'micro';
      readonly userId: string;
      readonly callId: string;
      readonly periodKey: string;
      readonly expectedForgetGeneration?: number;
    }
  | {
      readonly cadence: 'nightly';
      readonly userId: string;
      readonly periodKey: string;
      readonly callerTimeZone: string | null;
      readonly forceWindow?: boolean;
      readonly expectedForgetGeneration?: number;
    }
  | {
      readonly cadence: 'weekly';
      readonly userId: string;
      readonly periodKey: string;
      readonly expectedForgetGeneration?: number;
    };

export interface DreamRunnerOptions {
  readonly env?: Env;
  readonly now?: () => Date;
}

export type DreamRunnerResult =
  | { readonly executed: true; readonly status: 'completed'; readonly runRecord: DreamRunRecord }
  | {
      readonly executed: false;
      readonly status: 'skipped';
      readonly skipReason: DreamSkipReason;
      readonly runRecord: DreamRunRecord | null;
    }
  | {
      readonly executed: false;
      readonly status: 'failed';
      readonly errorName: string;
      readonly runRecord: DreamRunRecord | null;
    };

async function dispatchCadence(
  deps: DreamRunnerDeps,
  req: DreamRunRequest,
  forgetGeneration: number,
  now: Date,
  env: Env
): Promise<CadenceExecutionResult> {
  const verifyBeforeWrite = () =>
    evaluateSafetyGate(deps.safetyPort, req.userId, { expectedForgetGeneration: forgetGeneration });

  if (req.cadence === 'micro') {
    if (!deps.microPort) throw new Error('MissingMicroDreamPortError');
    return executeMicroDream(deps.microPort, {
      ...req,
      forgetGeneration,
      now,
      env,
      verifyBeforeWrite,
    });
  }
  if (req.cadence === 'nightly') {
    if (!deps.nightlyPort) throw new Error('MissingNightlyDreamPortError');
    return executeNightlyDream(deps.nightlyPort, {
      ...req,
      forgetGeneration,
      now,
      env,
      verifyBeforeWrite,
    });
  }
  if (!deps.weeklyPort) throw new Error('MissingWeeklyDreamPortError');
  return executeWeeklyDream(deps.weeklyPort, {
    ...req,
    forgetGeneration,
    now,
    env,
    verifyBeforeWrite,
  });
}

async function recordSkip(
  runsStore: DreamRunsStore,
  req: DreamRunRequest,
  runId: string,
  skipReason: DreamSkipReason,
  startedAt: Date,
  completedAt: Date
): Promise<DreamRunnerResult> {
  const skipRecord = buildDreamRunRecord({
    runId,
    userId: req.userId,
    cadence: req.cadence,
    periodKey: req.periodKey,
    status: 'skipped',
    skipReason,
    errorName: null,
    startedAt,
    completedAt,
    counts: EMPTY_DREAM_COUNTS,
  });
  const persisted = await persistDreamRunRecord(runsStore, skipRecord);
  log.info(
    {
      uid: req.userId,
      runId,
      cadence: req.cadence,
      periodKey: req.periodKey,
      status: 'skipped',
      skipReason,
    },
    'Dream run skipped'
  );
  return {
    executed: false,
    status: 'skipped',
    skipReason,
    runRecord: persisted.saved ? skipRecord : persisted.existingCompleted,
  };
}

/** Executes a single Dream cadence with flag, safety, idempotency, and zero-PII audit guarantees. */
export async function runDreamCadence(
  deps: DreamRunnerDeps,
  req: DreamRunRequest,
  opts: DreamRunnerOptions = {}
): Promise<DreamRunnerResult> {
  const env = opts.env ?? process.env;
  if (!dreamingEnabled(env)) {
    return { executed: false, status: 'skipped', skipReason: 'flag_off', runRecord: null };
  }
  if (!isValidDreamMemberId(req.userId)) {
    return { executed: false, status: 'skipped', skipReason: 'not_member', runRecord: null };
  }
  if (!isValidPeriodKey(req.cadence, req.periodKey)) {
    throw new RangeError(`dream-runner: invalid periodKey for cadence ${req.cadence}`);
  }

  const clock = opts.now ?? (() => new Date());
  const startedAt = clock();
  const idempotency = await checkDreamIdempotency(
    deps.runsStore,
    req.userId,
    req.cadence,
    req.periodKey
  );
  if (idempotency.duplicate) {
    return {
      executed: false,
      status: 'skipped',
      skipReason: 'duplicate_period',
      runRecord: idempotency.existingRun,
    };
  }

  const runId = idempotency.runId || deriveDreamRunId(req.cadence, req.userId, req.periodKey);
  const safety = await evaluateSafetyGate(deps.safetyPort, req.userId, {
    expectedForgetGeneration: req.expectedForgetGeneration,
  });
  if (!safety.allowed) {
    if (safety.reason === 'erased') {
      return { executed: false, status: 'skipped', skipReason: 'erased', runRecord: null };
    }
    return recordSkip(deps.runsStore, req, runId, safety.reason, startedAt, clock());
  }

  try {
    const outcome = await dispatchCadence(deps, req, safety.forgetGeneration, startedAt, env);
    if (!outcome.ok) {
      return recordSkip(deps.runsStore, req, runId, outcome.skipReason, startedAt, clock());
    }
    const doneRecord = buildDreamRunRecord({
      runId,
      userId: req.userId,
      cadence: req.cadence,
      periodKey: req.periodKey,
      status: 'completed',
      skipReason: null,
      errorName: null,
      startedAt,
      completedAt: clock(),
      counts: outcome.counts,
    });
    const persisted = await persistDreamRunRecord(deps.runsStore, doneRecord);
    if (persisted.existingCompleted) {
      return {
        executed: false,
        status: 'skipped',
        skipReason: 'duplicate_period',
        runRecord: persisted.existingCompleted,
      };
    }
    log.info(
      {
        uid: req.userId,
        runId,
        cadence: req.cadence,
        periodKey: req.periodKey,
        status: 'completed',
        durationMs: doneRecord.durationMs,
        counts: doneRecord.counts,
      },
      'Dream run completed'
    );
    return { executed: true, status: 'completed', runRecord: doneRecord };
  } catch (error: unknown) {
    const errorName = sanitizeErrorName(error);
    const failedRecord = buildDreamRunRecord({
      runId,
      userId: req.userId,
      cadence: req.cadence,
      periodKey: req.periodKey,
      status: 'failed',
      skipReason: null,
      errorName,
      startedAt,
      completedAt: clock(),
      counts: EMPTY_DREAM_COUNTS,
    });
    const persisted = await persistDreamRunRecord(deps.runsStore, failedRecord);
    log.error(
      {
        uid: req.userId,
        runId,
        cadence: req.cadence,
        periodKey: req.periodKey,
        status: 'failed',
        errorName,
      },
      'Dream run failed'
    );
    return {
      executed: false,
      status: 'failed',
      errorName,
      runRecord: persisted.saved ? failedRecord : persisted.existingCompleted,
    };
  }
}
