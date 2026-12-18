/**
 * Beyond-Frontier 2027 Wire 3 — Nightly Sleep-Time Stack Runner
 *
 * Composes merged production engines inside `handleMemoryConsolidation`
 * (`src/api/scheduled-jobs/memory-maintenance-jobs.ts`) behind
 * `FRONTIER_NIGHTLY_BEYOND_STACK` (default `off`):
 * 1. WCLS Causal Excursion Estimator (#5521) -> unbiased style-uplift calibration
 * 2. Multi-Domain Life Pareto Solver & Tomorrow Pre-Compiler (#5520) -> tomorrow intention
 * 3. Persisted Cognitive Loop Consolidation (#5495) -> `bogle_users/{uid}/frontier_cognitive/state`
 *
 * Strictly fail-closed on minor-held accounts (`backgroundHeld`).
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
  loadUserCognitiveState,
  saveUserCognitiveState,
  type CoachingStyleArm,
  type ProspectiveIntentionEntry,
} from '../../services/cognitive-loop/index.js';
import { solveLifeParetoFrontier, type LifeParetoInput } from '../../services/life-pareto/index.js';
import { getFirestoreDb } from '../../utils/firestore-utils.js';
import { backgroundHeld } from '../../utils/minor-care-background-hold.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'BeyondNightlyStack' });

interface NightlyBeyondUserInput {
  readonly userId: string;
  readonly minorHeld?: boolean;
  readonly nowIso?: string;
  readonly observedDayEnergy?: number;
  readonly observedDayStress?: number;
  readonly observedDayCognitiveLoad?: number;
  readonly mrtRecords?: readonly MrtDecisionRecord[];
  readonly paretoInput?: LifeParetoInput;
}

interface NightlyBeyondUserResult {
  readonly ran: boolean;
  readonly persisted: boolean;
  readonly tomorrowMoveLabel?: string;
  readonly causalExcursionEffect?: number;
  readonly nextDayBrief?: string;
}

/**
 * Runs the Beyond-Frontier nightly stack for one user and persists updated
 * beliefs and tomorrow's pre-compiled move into Firestore.
 */
async function runNightlyBeyondStackForUser(
  input: NightlyBeyondUserInput,
  dbOverride?: Firestore | null,
  env: Env = process.env
): Promise<NightlyBeyondUserResult> {
  if (!flagOn('FRONTIER_NIGHTLY_BEYOND_STACK', env)) {
    return { ran: false, persisted: false };
  }
  if (!isValidUserId(input.userId)) {
    return { ran: false, persisted: false };
  }
  if (input.minorHeld === true || (await backgroundHeld(input.userId))) {
    return { ran: false, persisted: false };
  }

  const nowIso = input.nowIso ?? new Date().toISOString();
  const state = await loadUserCognitiveState(input.userId, dbOverride);

  const styleFeedback: Partial<Record<CoachingStyleArm, number>> = {};
  let causalExcursionEffect: number | undefined;
  if (input.mrtRecords && input.mrtRecords.length > 0) {
    const wcls = estimateWclsExcursionEffect(input.mrtRecords);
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
  if (input.paretoInput) {
    const pareto = solveLifeParetoFrontier(input.paretoInput);
    if (pareto.recommendedMove) {
      tomorrowMoveLabel = pareto.recommendedMove.label;
      const expiresAtIso = new Date(
        (Date.parse(nowIso) || Date.now()) + 36 * 3_600_000
      ).toISOString();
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
    observedDayEnergy: input.observedDayEnergy ?? state.fastState.energy,
    observedDayStress: input.observedDayStress ?? state.fastState.stress,
    observedDayCognitiveLoad: input.observedDayCognitiveLoad ?? state.fastState.cognitiveLoad,
    ...(Object.keys(styleFeedback).length > 0 ? { styleFeedback } : {}),
    ...(newIntentions.length > 0 ? { newIntentions } : {}),
  });

  const saved = await saveUserCognitiveState(consolidated.updatedState, dbOverride);
  return {
    ran: true,
    persisted: saved.persisted,
    tomorrowMoveLabel,
    causalExcursionEffect,
    nextDayBrief: consolidated.nextDayBrief,
  };
}

/**
 * Bounded nightly batch runner invoked from `handleMemoryConsolidation` when
 * `FRONTIER_NIGHTLY_BEYOND_STACK=on`.
 */
export async function runNightlyBeyondStackBatch(
  dbOverride?: Firestore | null,
  env: Env = process.env,
  opts?: { readonly maxUsers?: number; readonly userInputs?: readonly NightlyBeyondUserInput[] }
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

  const maxUsers = opts?.maxUsers ?? 50;
  const inputs: readonly NightlyBeyondUserInput[] =
    opts?.userInputs ??
    (
      await db
        .collection('bogle_users')
        .limit(Math.max(1, Math.min(100, maxUsers)))
        .get()
    ).docs.map((doc) => ({ userId: doc.id }));

  let usersUpdated = 0;
  const results: NightlyBeyondUserResult[] = [];
  for (const input of inputs) {
    try {
      const res = await runNightlyBeyondStackForUser(input, db, env);
      results.push(res);
      if (res.ran && res.persisted) usersUpdated += 1;
    } catch (err) {
      log.warn(
        { userId: input.userId, error: err instanceof Error ? err.message : 'unknown' },
        'Beyond nightly stack skipped user'
      );
    }
  }
  return { ran: true, usersUpdated, results };
}
