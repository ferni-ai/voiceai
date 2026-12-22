/**
 * Nightly Frontier 2027 Sleep-Time Consolidation Hook
 *
 * Bridges nightly scheduled runs (`handlePondering`) into the per-user Frontier
 * cognitive loop (`bogle_users/{uid}/frontier_cognitive/state`):
 * - Loads the user's stored state via `loadStoredCognitiveState`; a user with no
 *   stored state is skipped, so the job never creates a state doc on its own
 * - Runs `applyOvernightLoopConsolidation` and persists via `saveUserCognitiveState`
 *
 * The nightly run has no episodes or day observations of its own, so it distills no
 * playbooks (the authenticated sleep route does that) and takes the stored fast state as
 * the day's observation.
 *
 * Strictly off unless `FRONTIER_COGNITIVE_LOOP=on`, and always skips minor-held accounts.
 *
 * @module api/scheduled-jobs/frontier-sleep-hook
 */

import type { Firestore } from '@google-cloud/firestore';
import { flagOn, type Env } from '../../config/env-flag.js';
import {
  applyOvernightLoopConsolidation,
  isValidUserId,
  loadStoredCognitiveState,
  saveUserCognitiveState,
} from '../../services/cognitive-loop/index.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'FrontierSleepHook' });

interface NightlyFrontierConsolidationInput {
  userId: string;
  minorHeld?: boolean;
  nowIso?: string;
}

interface NightlyFrontierConsolidationResult {
  ran: boolean;
  persisted: boolean;
  expiredIntentionsPruned: number;
  nextDayBrief?: string;
}

const NOT_RUN: NightlyFrontierConsolidationResult = {
  ran: false,
  persisted: false,
  expiredIntentionsPruned: 0,
};

/**
 * Executes nightly Frontier 2027 cognitive consolidation for one user.
 * Returns a clean no-op when `FRONTIER_COGNITIVE_LOOP` is off, the account is minor-held,
 * or the user has no stored cognitive state.
 */
export async function runNightlyFrontierConsolidation(
  input: NightlyFrontierConsolidationInput,
  dbOverride?: Firestore | null,
  env: Env = process.env
): Promise<NightlyFrontierConsolidationResult> {
  if (!flagOn('FRONTIER_COGNITIVE_LOOP', env) || input.minorHeld) return NOT_RUN;
  if (!isValidUserId(input.userId)) return NOT_RUN;

  const current = await loadStoredCognitiveState(input.userId, dbOverride);
  if (!current) return NOT_RUN;

  const consolidated = applyOvernightLoopConsolidation(current, {
    nowIso: input.nowIso,
    observedDayEnergy: current.fastState.energy,
    observedDayStress: current.fastState.stress,
    observedDayCognitiveLoad: current.fastState.cognitiveLoad,
    newPlaybooks: [],
    newCautions: [],
  });

  const saved = await saveUserCognitiveState(consolidated.updatedState, dbOverride);
  log.info(
    {
      event: 'FRONTIER_NIGHTLY_CONSOLIDATION_RAN',
      persisted: saved.persisted,
      expiredIntentionsPruned: consolidated.expiredIntentionsPruned,
    },
    'Nightly Frontier cognitive consolidation completed'
  );

  return {
    ran: true,
    persisted: saved.persisted,
    expiredIntentionsPruned: consolidated.expiredIntentionsPruned,
    nextDayBrief: consolidated.nextDayBrief,
  };
}
