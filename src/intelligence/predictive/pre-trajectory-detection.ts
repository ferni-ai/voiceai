/**
 * Pre-Trajectory Detection - Better Than Human v4
 *
 * > "We see the storm before the clouds form."
 *
 * Predicts emotional shifts before symptoms appear by learning precursor
 * patterns unique to each user. Decomposed into cohesive sub-modules under
 * `./pre-trajectory/`.
 *
 * @module intelligence/predictive/pre-trajectory-detection
 */

import {
  evaluateGenericPatterns,
  evaluateGenericTrajectory,
  evaluatePattern,
} from './pre-trajectory/pattern-evaluation.js';
import { formatPreTrajectoryContext } from './pre-trajectory/preventive-actions.js';
import { userProfiles } from './pre-trajectory/profile-store.js';
import {
  recordConversationSignals,
  recordPrecursorObservation,
  recordTrajectoryEvent,
} from './pre-trajectory/signal-recording.js';
import type { EmotionalTrajectory, TrajectoryPrediction } from './pre-trajectory/types.js';

export type {
  EmotionalTrajectory,
  PrecursorObservation,
  PrecursorPattern,
  PrecursorSignal,
  TrajectoryPrediction,
} from './pre-trajectory/types.js';

export {
  recordConversationSignals,
  recordPrecursorObservation,
  recordTrajectoryEvent,
} from './pre-trajectory/signal-recording.js';

/**
 * Get all trajectory predictions for a user.
 */
export function predictTrajectories(userId: string): TrajectoryPrediction[] {
  const profile = userProfiles.get(userId);
  if (!profile) return [];

  const predictions: TrajectoryPrediction[] = [];

  for (const [trajectory, pattern] of profile.patterns) {
    const prediction = evaluatePattern(profile, trajectory, pattern);
    if (prediction && prediction.probability >= 0.3) {
      predictions.push(prediction);
    }
  }

  for (const pred of evaluateGenericPatterns(profile)) {
    if (!predictions.some((p) => p.trajectory === pred.trajectory)) {
      predictions.push(pred);
    }
  }

  predictions.sort((a, b) => b.probability - a.probability);
  return predictions;
}

/**
 * Get high-priority trajectory alerts.
 */
export function getTrajectoryAlerts(userId: string): TrajectoryPrediction[] {
  return predictTrajectories(userId).filter(
    (p) => p.severity === 'warning' || p.severity === 'alert'
  );
}

/**
 * Predict a specific trajectory.
 */
export function predictSpecificTrajectory(
  userId: string,
  trajectory: EmotionalTrajectory
): TrajectoryPrediction | null {
  const profile = userProfiles.get(userId);
  if (!profile) return null;

  const pattern = profile.patterns.get(trajectory);
  if (pattern) {
    return evaluatePattern(profile, trajectory, pattern);
  }

  return evaluateGenericTrajectory(profile, trajectory);
}

/**
 * Build pre-trajectory context for LLM injection.
 */
export function buildPreTrajectoryContext(userId: string): string {
  return formatPreTrajectoryContext(predictTrajectories(userId));
}

export const preTrajectoryDetection = {
  recordPrecursorObservation,
  recordTrajectoryEvent,
  recordConversationSignals,
  predictTrajectories,
  getTrajectoryAlerts,
  predictSpecificTrajectory,
  buildPreTrajectoryContext,
};

export default preTrajectoryDetection;
