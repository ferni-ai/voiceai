/**
 * Beyond-Frontier 2027 Wire 2 — Causal Outreach Restraint Gate
 *
 * Uses merged Trait–State Kalman filter & Contextual Uplift Bandit (#5458) inside
 * `cadenceHold` (`outreach-cadence.ts`, called by `automated-scheduler.ts`) behind
 * `FRONTIER_LIVE_MEMORY_OUTREACH`. Derives fatigue inputs strictly from the three
 * real `bogle_users` cadence fields (`outreachUnanswered`, engagement `level`, and
 * days since `lastTalkedAt`), reshaping the hold threshold rather than reading
 * external stress/energy fields.
 *
 * @module services/outreach/frontier-outreach-gate
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import {
  createInitialTraitState,
  createUpliftBandit,
  recordDelayedOutcome,
  selectCoachingMove,
  toCoachingContextVector,
  updateTraitState,
} from '../cognitive/index.js';

const DAY_MS = 24 * 60 * 60 * 1000;

const LEVEL_FATIGUE: Record<'high' | 'medium' | 'low' | 'silent', number> = {
  high: 0.1,
  medium: 0.35,
  low: 0.65,
  silent: 0.85,
};

/**
 * Returns a restraint hold reason when `FRONTIER_LIVE_MEMORY_OUTREACH=on` and
 * real `bogle_users` unanswered-outreach + disengagement cadence signals favor
 * `intentional_silence`, or `null` when off or safe to reach out.
 */
export function causalOutreachRestraintHold(
  unanswered: number,
  level: 'high' | 'medium' | 'low' | 'silent',
  lastTalkedMs: number | undefined,
  now = Date.now(),
  env: Env = process.env
): string | null {
  if (!flagOn('FRONTIER_LIVE_MEMORY_OUTREACH', env)) return null;

  const daysQuiet = lastTalkedMs !== undefined ? Math.max(0, (now - lastTalkedMs) / DAY_MS) : 21;
  const quietPressure = Math.min(1, daysQuiet / 21);
  const unansweredPressure = Math.min(1, Math.max(0, unanswered) / 2.2);
  const levelPressure = LEVEL_FATIGUE[level];

  const fatigueLoad = Math.min(
    1,
    0.5 * unansweredPressure + 0.3 * levelPressure + 0.2 * quietPressure
  );
  const receptivityReserve = Math.max(0.05, 1 - fatigueLoad);

  const snapshot = updateTraitState(createInitialTraitState(), {
    stateSignals: {
      stressLevel: fatigueLoad,
      cognitiveLoad: Math.min(1, 0.6 * unansweredPressure + 0.4 * levelPressure),
      energyReserve: receptivityReserve,
    },
  });

  const ctx = toCoachingContextVector(snapshot);
  const overloadScore =
    0.45 * snapshot.liveState.stressLevel.mean +
    0.35 * snapshot.liveState.cognitiveLoad.mean +
    0.2 * (1 - snapshot.liveState.energyReserve.mean);

  let bandit = createUpliftBandit(ctx.length, 0.25);
  bandit = recordDelayedOutcome(bandit, 'intentional_silence', [0.85, 0.85, 0.2, 0.5, 0.5], 0.8);
  bandit = recordDelayedOutcome(bandit, 'micro_step', [0.85, 0.85, 0.2, 0.5, 0.5], -0.6);
  bandit = recordDelayedOutcome(bandit, 'micro_step', [0.25, 0.25, 0.8, 0.7, 0.7], 0.75);

  const decision = selectCoachingMove(bandit, ctx);
  if (
    overloadScore >= 0.64 ||
    (overloadScore >= 0.55 && decision.chosenArm === 'intentional_silence')
  ) {
    return 'Causal restraint hold (unanswered/disengagement fatigue)';
  }

  return null;
}
