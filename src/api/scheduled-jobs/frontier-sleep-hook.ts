/**
 * Nightly Frontier 2027 Sleep-Time Consolidation Hook
 *
 * Bridges nightly scheduled runs (`handlePondering`) into the per-user Frontier
 * cognitive loop (`bogle_users/{uid}/frontier_cognitive/state`):
 * - Loads per-user state via `loadUserCognitiveState`
 * - Optionally distills episodic playbooks/cautions via `runSleepTimeConsolidation`
 *   when `FRONTIER_SLEEP_PLAYBOOKS=on`
 * - Runs `applyOvernightLoopConsolidation` and persists via `saveUserCognitiveState`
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
  loadUserCognitiveState,
  saveUserCognitiveState,
  type CognitivePlaybookEntry,
} from '../../services/cognitive-loop/index.js';
import {
  runSleepTimeConsolidation,
  type BeliefExpectation,
  type ConsolidationEpisode,
} from '../../services/sleep-consolidation/index.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'FrontierSleepHook' });

interface NightlyFrontierConsolidationInput {
  userId: string;
  minorHeld?: boolean;
  nowIso?: string;
  observedDayEnergy?: number;
  observedDayStress?: number;
  observedDayCognitiveLoad?: number;
  episodes?: readonly ConsolidationEpisode[];
}

interface NightlyFrontierConsolidationResult {
  ran: boolean;
  persisted: boolean;
  distilledPlaybooks: number;
  expiredIntentionsPruned: number;
  nextDayBrief?: string;
}

const DEFAULT_SLEEP_PRIOR: BeliefExpectation = {
  expectedDist: { calm: 0.6, focused: 0.25, stressed: 0.15 },
};

/**
 * Executes nightly Frontier 2027 cognitive consolidation for one user.
 * Returns a clean no-op when `FRONTIER_COGNITIVE_LOOP` is off or account is minor-held.
 */
export async function runNightlyFrontierConsolidation(
  input: NightlyFrontierConsolidationInput,
  dbOverride?: Firestore | null,
  env: Env = process.env
): Promise<NightlyFrontierConsolidationResult> {
  if (!flagOn('FRONTIER_COGNITIVE_LOOP', env) || input.minorHeld) {
    return { ran: false, persisted: false, distilledPlaybooks: 0, expiredIntentionsPruned: 0 };
  }
  if (!isValidUserId(input.userId)) {
    return { ran: false, persisted: false, distilledPlaybooks: 0, expiredIntentionsPruned: 0 };
  }

  const current = await loadUserCognitiveState(input.userId, dbOverride);

  let newPlaybooks: CognitivePlaybookEntry[] = [];
  let newCautions: string[] = [];
  if (flagOn('FRONTIER_SLEEP_PLAYBOOKS', env) && input.episodes && input.episodes.length > 0) {
    const sleep = runSleepTimeConsolidation(input.episodes, DEFAULT_SLEEP_PRIOR);
    newPlaybooks = sleep.distilledPlaybooks.map((pb) => ({
      id: pb.playbookId,
      trigger: pb.triggerLabel,
      rule: `${pb.preferredTone}: ${pb.steps.join('; ')}`.slice(0, 220),
      confidence: Math.max(0.5, Math.min(1, pb.successRate)),
    }));
    newCautions = sleep.cautionLessons.map((c) => `Avoid ${c.avoidTone} during ${c.triggerLabel}`);
  }

  const consolidated = applyOvernightLoopConsolidation(current, {
    nowIso: input.nowIso,
    observedDayEnergy: input.observedDayEnergy ?? current.fastState.energy,
    observedDayStress: input.observedDayStress ?? current.fastState.stress,
    observedDayCognitiveLoad: input.observedDayCognitiveLoad ?? current.fastState.cognitiveLoad,
    newPlaybooks,
    newCautions,
  });

  const saved = await saveUserCognitiveState(consolidated.updatedState, dbOverride);
  log.info(
    {
      event: 'FRONTIER_NIGHTLY_CONSOLIDATION_RAN',
      persisted: saved.persisted,
      distilledPlaybooks: newPlaybooks.length,
      expiredIntentionsPruned: consolidated.expiredIntentionsPruned,
    },
    'Nightly Frontier cognitive consolidation completed'
  );

  return {
    ran: true,
    persisted: saved.persisted,
    distilledPlaybooks: newPlaybooks.length,
    expiredIntentionsPruned: consolidated.expiredIntentionsPruned,
    nextDayBrief: consolidated.nextDayBrief,
  };
}
