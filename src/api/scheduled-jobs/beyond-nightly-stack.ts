/**
 * Beyond-Frontier 2027 Wire 3 — Nightly Sleep-Time Stack Runner
 *
 * Composes merged production engines inside `handleMemoryConsolidation`
 * (`src/api/scheduled-jobs/memory-maintenance-jobs.ts`) behind
 * `FRONTIER_NIGHTLY_BEYOND_STACK` (default `off`):
 * 1. Loads per-user MRT records & Pareto plans from
 *    `bogle_users/{uid}/frontier_cognitive/nightly_inputs` (written by
 *    `/wearables/causal-mrt` and `/api/ambient-mode/life-pareto`).
 * 2. Runs WCLS Causal Excursion Estimator (#5521) -> unbiased style-uplift calibration.
 * 3. Runs Multi-Domain Life Pareto Solver & Tomorrow Pre-Compiler (#5520) -> 36h intention.
 * 4. Persists updated state to `bogle_users/{uid}/frontier_cognitive/state` (#5495).
 *
 * Each stored input counts only within the plan horizon (36h) after its own save time, and
 * the pre-compiled intention expires at the end of the plan's horizon, so a plan posted once
 * is not replayed as tomorrow's move every night, and fresh MRT records don't revive it.
 *
 * Skips, before any read or write, everyone nightly calibration skips (`nightlyHoldReason`).
 *
 * @module api/scheduled-jobs/beyond-nightly-stack
 */

import type { Firestore } from '@google-cloud/firestore';
import { flagOn, type Env } from '../../config/env-flag.js';
import {
  estimateWclsExcursionEffect,
  type MrtDecisionRecord,
} from '../../services/causal-mrt/index.js';
import {
  applyOvernightLoopConsolidation,
  isValidUserId,
  loadNightlyBeyondInputs,
  loadUserCognitiveState,
  saveUserCognitiveState,
  type CoachingStyleArm,
  type ProspectiveIntentionEntry,
} from '../../services/cognitive-loop/index.js';
import { solveLifeParetoFrontier } from '../../services/life-pareto/index.js';
import { nightlyHoldReason } from '../../services/sentient-calibration/calibration-store.js';
import { getFirestoreDb } from '../../utils/firestore-utils.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'BeyondNightlyStack' });

/** How long saved inputs describe "tomorrow": the window they are used in and the plan's expiry. */
const PLAN_HORIZON_MS = 36 * 3_600_000;

interface NightlyBeyondUserResult {
  readonly userId: string;
  readonly ran: boolean;
  readonly persisted: boolean;
  readonly tomorrowMoveLabel?: string;
  readonly causalExcursionEffect?: number;
  readonly nextDayBrief?: string;
}

type StoredNightlyInputs = Awaited<ReturnType<typeof loadNightlyBeyondInputs>>;

/**
 * Keeps each stored input only while its own save time is inside the plan horizon. An input
 * past it describes a day that is over: replaying it would re-arm an old plan or pull the
 * style estimate toward the same old records every night, and a fresh save of one input must
 * not revive the other.
 */
function inputsWithinHorizon(
  stored: StoredNightlyInputs,
  nowIso: string
): {
  readonly mrtRecords: readonly MrtDecisionRecord[];
  readonly pareto?: NonNullable<StoredNightlyInputs>['pareto'];
} {
  const nowMs = Date.parse(nowIso);
  const withinHorizon = (savedAtIso: string): boolean => {
    const savedAtMs = Date.parse(savedAtIso);
    return Number.isFinite(savedAtMs) && nowMs - savedAtMs <= PLAN_HORIZON_MS;
  };
  const mrt = stored?.mrt;
  const pareto = stored?.pareto;
  return {
    mrtRecords: mrt !== undefined && withinHorizon(mrt.savedAtIso) ? mrt.records : [],
    ...(pareto !== undefined && withinHorizon(pareto.savedAtIso) ? { pareto } : {}),
  };
}

async function runNightlyBeyondStackForUser(
  userId: string,
  db: Firestore,
  env: Env,
  nowIso: string
): Promise<NightlyBeyondUserResult> {
  if (
    !isValidUserId(userId) ||
    (await nightlyHoldReason(db, userId, { now: new Date(nowIso) })) !== null
  ) {
    return { userId, ran: false, persisted: false };
  }

  const { mrtRecords, pareto } = inputsWithinHorizon(
    await loadNightlyBeyondInputs(userId, db),
    nowIso
  );
  if (mrtRecords.length === 0 && !pareto) {
    return { userId, ran: false, persisted: false };
  }

  const state = await loadUserCognitiveState(userId, db);

  const styleFeedback: Partial<Record<CoachingStyleArm, number>> = {};
  let causalExcursionEffect: number | undefined;
  if (mrtRecords.length > 0) {
    const wcls = estimateWclsExcursionEffect(mrtRecords);
    if (wcls.eligibleCount > 0) {
      causalExcursionEffect = wcls.marginalExcursionEffect;
      if (wcls.marginalExcursionEffect <= -0.05) {
        styleFeedback.intentional_silence = 0.55;
        styleFeedback.micro_action = -0.35;
      } else if (wcls.marginalExcursionEffect >= 0.08) {
        styleFeedback.micro_action = 0.45;
      }
    }
  }

  const newIntentions: ProspectiveIntentionEntry[] = [];
  let tomorrowMoveLabel: string | undefined;
  if (pareto) {
    const solved = solveLifeParetoFrontier(pareto.input);
    if (solved.recommendedMove) {
      tomorrowMoveLabel = solved.recommendedMove.label;
      const expiresAtIso = new Date(Date.parse(pareto.savedAtIso) + PLAN_HORIZON_MS).toISOString();
      newIntentions.push({
        id: `pareto-${solved.recommendedMove.id}`.slice(0, 64),
        cueKeywords: ['tomorrow', 'schedule', 'morning', 'plan', 'energy'],
        prompt: solved.tomorrowBrief.slice(0, 240),
        expiresAtIso,
        priority: 0.85,
      });
    }
  }

  const consolidated = applyOvernightLoopConsolidation(state, {
    nowIso,
    observedDayEnergy: state.fastState.energy,
    observedDayStress: state.fastState.stress,
    observedDayCognitiveLoad: state.fastState.cognitiveLoad,
    ...(Object.keys(styleFeedback).length > 0 ? { styleFeedback } : {}),
    ...(newIntentions.length > 0 ? { newIntentions } : {}),
  });

  const saved = await saveUserCognitiveState(consolidated.updatedState, db);
  return {
    userId,
    ran: true,
    persisted: saved.persisted,
    tomorrowMoveLabel,
    causalExcursionEffect,
    nextDayBrief: consolidated.nextDayBrief,
  };
}

/**
 * Bounded nightly batch runner invoked from `handleMemoryConsolidation` when
 * `FRONTIER_NIGHTLY_BEYOND_STACK=on`. Reads real per-user MRT records and
 * Pareto plans from Firestore (no test-only input overrides).
 */
export async function runNightlyBeyondStackBatch(
  dbOverride?: Firestore | null,
  env: Env = process.env,
  maxUsers = 50
): Promise<{
  ran: boolean;
  usersUpdated: number;
  results: NightlyBeyondUserResult[];
}> {
  if (!flagOn('FRONTIER_NIGHTLY_BEYOND_STACK', env)) {
    return { ran: false, usersUpdated: 0, results: [] };
  }
  const db = dbOverride === undefined ? getFirestoreDb() : dbOverride;
  if (!db) return { ran: true, usersUpdated: 0, results: [] };

  const snap = await db
    .collection('bogle_users')
    .orderBy('frontierNightlyInputsUpdatedAtIso', 'desc')
    .limit(Math.max(1, Math.min(100, maxUsers)))
    .get();

  const nowIso = new Date().toISOString();
  let usersUpdated = 0;
  const results: NightlyBeyondUserResult[] = [];
  for (const doc of snap.docs) {
    try {
      const res = await runNightlyBeyondStackForUser(doc.id, db, env, nowIso);
      results.push(res);
      if (res.ran && res.persisted) usersUpdated += 1;
    } catch (err) {
      log.warn(
        { userId: doc.id, error: err instanceof Error ? err.message : 'unknown' },
        'Beyond nightly stack skipped user'
      );
    }
  }
  return { ran: true, usersUpdated, results };
}
