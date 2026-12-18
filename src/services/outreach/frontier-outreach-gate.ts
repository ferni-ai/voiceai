/**
 * Beyond-Frontier 2027 Wire 2 — Causal Outreach Restraint Gate
 *
 * Uses merged Trait–State Kalman filter & Contextual Uplift Bandit (#5458) inside
 * `cadenceHold` (`outreach-cadence.ts`, called by `automated-scheduler.ts`) behind
 * `FRONTIER_LIVE_MEMORY_OUTREACH` to hold back proactive outreach when the caller's
 * stress/overload/fatigue context favors `intentional_silence` over another nudge.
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

function readUnitMetric(user: Record<string, unknown>, key: string, fallback: number): number {
  const val = Object.hasOwn(user, key) ? user[key] : undefined;
  return typeof val === 'number' && Number.isFinite(val) ? Math.max(0, Math.min(1, val)) : fallback;
}

/**
 * Returns a restraint hold reason when `FRONTIER_LIVE_MEMORY_OUTREACH=on` and
 * the caller's Trait–State / Causal Uplift context favors `intentional_silence`,
 * or `null` when off or safe to reach out.
 */
export function causalOutreachRestraintHold(
  user: Record<string, unknown>,
  unanswered: number,
  level: 'high' | 'medium' | 'low' | 'silent',
  env: Env = process.env
): string | null {
  if (!flagOn('FRONTIER_LIVE_MEMORY_OUTREACH', env)) return null;

  const observedStress = readUnitMetric(user, 'recentStress', 0.35);
  const observedLoad = readUnitMetric(user, 'recentCognitiveLoad', 0.35);
  const observedEnergy = readUnitMetric(user, 'recentEnergy', 0.65);

  const fatiguePressure = Math.min(
    1,
    unanswered * 0.28 + (level === 'silent' ? 0.25 : level === 'low' ? 0.15 : 0)
  );
  const effectiveStress = Math.min(1, observedStress + fatiguePressure * 0.35);
  const effectiveLoad = Math.min(1, observedLoad + fatiguePressure * 0.3);

  const snapshot = updateTraitState(createInitialTraitState(), {
    stateSignals: {
      stressLevel: effectiveStress,
      cognitiveLoad: effectiveLoad,
      energyReserve: observedEnergy,
    },
  });

  const ctx = toCoachingContextVector(snapshot);
  const overloadScore =
    0.45 * snapshot.liveState.stressLevel.mean +
    0.35 * snapshot.liveState.cognitiveLoad.mean +
    0.2 * (1 - snapshot.liveState.energyReserve.mean);

  // Seed bandit prior with causal penalty for nudging under overload vs restraint
  let bandit = createUpliftBandit(ctx.length, 0.25);
  bandit = recordDelayedOutcome(bandit, 'intentional_silence', [0.85, 0.85, 0.2, 0.5, 0.5], 0.8);
  bandit = recordDelayedOutcome(bandit, 'micro_step', [0.85, 0.85, 0.2, 0.5, 0.5], -0.6);
  bandit = recordDelayedOutcome(bandit, 'micro_step', [0.25, 0.25, 0.8, 0.7, 0.7], 0.75);

  const decision = selectCoachingMove(bandit, ctx);
  if (
    overloadScore >= 0.68 ||
    (overloadScore >= 0.58 && decision.chosenArm === 'intentional_silence')
  ) {
    return 'Causal restraint hold (overload/fatigue)';
  }

  return null;
}
