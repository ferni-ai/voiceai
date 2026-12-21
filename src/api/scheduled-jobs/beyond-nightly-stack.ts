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
 * Stored inputs count only within the plan horizon (36h) after they were saved, and the
 * pre-compiled intention expires at the end of that horizon, so a plan posted once is not
 * replayed as tomorrow's move every night.
 *
 * Strictly fail-closed on minor-held accounts (`backgroundHeld`).
 *
 * @module api/scheduled-jobs/beyond-nightly-stack
 */

import type { Firestore } from '@google-cloud/firestore';
import { flagOn, type Env } from '../../config/env-flag.js';
import { estimateWclsExcursionEffect } from '../../services/causal-mrt/index.js';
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
import { getFirestoreDb } from '../../utils/firestore-utils.js';
import { backgroundHeld } from '../../utils/minor-care-background-hold.js';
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

async function runNightlyBeyondStackForUser(
  userId: string,
  db: Firestore,
  env: Env,
  nowIso: string
): Promise<NightlyBeyondUserResult> {
  if (!isValidUserId(userId) || (await backgroundHeld(userId))) {
    return { userId, ran: false, persisted: false };
  }

  const stored = await loadNightlyBeyondInputs(userId, db);
  if (!stored || (!stored.mrtRecords?.length && !stored.paretoInput)) {
    return { userId, ran: false, persisted: false };
  }
  // Inputs past the horizon describe a day that is over: replaying them would re-arm an old
  // plan and pull the style estimate toward the same old records every night.
  const savedAtMs = Date.parse(stored.updatedAtIso ?? '');
  if (!Number.isFinite(savedAtMs) || Date.parse(nowIso) - savedAtMs > PLAN_HORIZON_MS) {
    return { userId, ran: false, persisted: false };
  }

  const state = await loadUserCognitiveState(userId, db);

  const styleFeedback: Partial<Record<CoachingStyleArm, number>> = {};
  let causalExcursionEffect: number | undefined;
  if (stored.mrtRecords && stored.mrtRecords.length > 0) {
    const wcls = estimateWclsExcursionEffect(stored.mrtRecords);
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
  if (stored.paretoInput) {
    const pareto = solveLifeParetoFrontier(stored.paretoInput);
    if (pareto.recommendedMove) {
      tomorrowMoveLabel = pareto.recommendedMove.label;
      const expiresAtIso = new Date(savedAtMs + PLAN_HORIZON_MS).toISOString();
      newIntentions.push({
        id: `pareto-${pareto.recommendedMove.id}`.slice(0, 64),
        cueKeywords: ['tomorrow', 'schedule', 'morning', 'plan', 'energy'],
        prompt: pareto.tomorrowBrief.slice(0, 240),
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
