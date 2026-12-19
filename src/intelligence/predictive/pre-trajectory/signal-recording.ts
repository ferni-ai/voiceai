/**
 * Precursor observation and trajectory event recording for Pre-Trajectory Detection.
 *
 * @module intelligence/predictive/pre-trajectory/signal-recording
 */

import { createLogger } from '../../../utils/safe-logger.js';
import { getOrCreateProfile, updateBaseline } from './profile-store.js';
import {
  PRE_TRAJECTORY_CONFIG,
  type EmotionalTrajectory,
  type PrecursorObservation,
  type PrecursorSignal,
  type UserTrajectoryProfile,
} from './types.js';

const log = createLogger({ module: 'PreTrajectoryDetection' });

interface ConversationSignalAnalysis {
  emotionalValence?: number;
  emotionalVolatility?: number;
  messageLength?: number;
  responseLatency?: number;
  selfTalkValence?: number;
  futureOrientation?: number;
  socialMentions?: number;
  topicDiversity?: number;
}

function updatePatterns(
  profile: UserTrajectoryProfile,
  trajectory: EmotionalTrajectory,
  precedingObservations: PrecursorObservation[]
): void {
  let pattern = profile.patterns.get(trajectory);

  if (!pattern) {
    pattern = {
      trajectory,
      signals: [],
      accuracy: 0.5,
      observationCount: 0,
    };
    profile.patterns.set(trajectory, pattern);
  }

  pattern.observationCount++;

  for (const obs of precedingObservations) {
    const existingSignal = pattern.signals.find((s) => s.signal === obs.signal);

    if (existingSignal) {
      existingSignal.reliability = existingSignal.reliability * 0.9 + 0.1;
      existingSignal.weight = existingSignal.weight * 0.9 + Math.abs(obs.deviation) * 0.05;
    } else {
      pattern.signals.push({
        signal: obs.signal,
        direction: obs.deviation > 0 ? 'increase' : 'decrease',
        typicalLeadTime: Date.now() - obs.timestamp,
        reliability: 0.3,
        weight: 0.5,
      });
    }
  }

  pattern.signals = pattern.signals.filter((s) => s.reliability > 0.1);
  pattern.signals.sort((a, b) => b.reliability - a.reliability);
}

/**
 * Record a precursor observation.
 */
export function recordPrecursorObservation(
  userId: string,
  signal: PrecursorSignal,
  value: number,
  source = 'conversation'
): void {
  const profile = getOrCreateProfile(userId);
  const now = Date.now();

  let baseline = profile.baselines.get(signal);
  if (!baseline) {
    baseline = {
      mean: 0.5,
      stdDev: 0.15,
      min: 0.5,
      max: 0.5,
      recentTrend: 0,
      lastUpdated: now,
      sampleCount: 0,
    };
    profile.baselines.set(signal, baseline);
  }

  const deviation = baseline.stdDev > 0 ? (value - baseline.mean) / baseline.stdDev : 0;

  const observation: PrecursorObservation = {
    signal,
    value,
    baseline: baseline.mean,
    deviation,
    timestamp: now,
    confidence: baseline.sampleCount >= PRE_TRAJECTORY_CONFIG.MIN_BASELINE_SAMPLES ? 0.8 : 0.4,
    source,
  };

  profile.recentObservations.push(observation);
  if (profile.recentObservations.length > PRE_TRAJECTORY_CONFIG.MAX_RECENT_OBSERVATIONS) {
    profile.recentObservations.shift();
  }

  updateBaseline(baseline, value);
  profile.lastUpdated = now;

  if (Math.abs(deviation) >= PRE_TRAJECTORY_CONFIG.DEVIATION_THRESHOLD) {
    log.debug(
      {
        userId,
        signal,
        value,
        baseline: baseline.mean,
        deviation: deviation.toFixed(2),
      },
      '⚡ Significant precursor deviation detected'
    );
  }
}

/**
 * Record that a trajectory actually occurred (for learning).
 */
export function recordTrajectoryEvent(
  userId: string,
  trajectory: EmotionalTrajectory,
  severity: number,
  duration?: number
): void {
  const profile = getOrCreateProfile(userId);
  const now = Date.now();

  const lookbackMs = PRE_TRAJECTORY_CONFIG.MAX_PREDICTION_HORIZON_HOURS * 60 * 60 * 1000;
  const precedingObservations = profile.recentObservations.filter(
    (obs) => now - obs.timestamp < lookbackMs && Math.abs(obs.deviation) >= 1
  );

  const precursorsObserved = [...new Set(precedingObservations.map((o) => o.signal))];
  const avgLeadTime =
    precedingObservations.length > 0
      ? precedingObservations.reduce((sum, o) => sum + (now - o.timestamp), 0) /
        precedingObservations.length
      : 0;

  profile.trajectoryHistory.push({
    trajectory,
    startedAt: now,
    precursorsObserved,
    leadTimeMs: avgLeadTime,
    severity,
    duration: duration ?? 0,
  });

  updatePatterns(profile, trajectory, precedingObservations);

  const currentVulnerability = profile.vulnerabilities.get(trajectory) ?? 0.5;
  profile.vulnerabilities.set(trajectory, currentVulnerability * 0.9 + severity * 0.1);
  profile.lastUpdated = now;

  log.info(
    {
      userId,
      trajectory,
      severity,
      precursorsObserved,
      avgLeadTime: `${Math.round(avgLeadTime / (1000 * 60 * 60))}h`,
    },
    '📊 Trajectory event recorded for learning'
  );
}

const CONVERSATION_SIGNAL_MAPPERS: ReadonlyArray<{
  key: keyof ConversationSignalAnalysis;
  signal: PrecursorSignal;
  normalize: (raw: number) => number;
}> = [
  { key: 'emotionalValence', signal: 'valence_shift', normalize: (v) => (v + 1) / 2 },
  { key: 'emotionalVolatility', signal: 'emotional_volatility', normalize: (v) => v },
  { key: 'messageLength', signal: 'message_length_change', normalize: (v) => Math.min(1, v) },
  { key: 'responseLatency', signal: 'response_latency', normalize: (v) => Math.min(1, v) },
  { key: 'selfTalkValence', signal: 'self_talk_shift', normalize: (v) => (v + 1) / 2 },
  { key: 'futureOrientation', signal: 'future_focus_change', normalize: (v) => (v + 1) / 2 },
  { key: 'socialMentions', signal: 'social_pattern_change', normalize: (v) => Math.min(1, v) },
  { key: 'topicDiversity', signal: 'topic_shift', normalize: (v) => v },
];

/**
 * Record multiple signals from a conversation analysis.
 */
export function recordConversationSignals(
  userId: string,
  analysis: ConversationSignalAnalysis
): void {
  for (const mapper of CONVERSATION_SIGNAL_MAPPERS) {
    const raw = analysis[mapper.key];
    if (raw !== undefined) {
      recordPrecursorObservation(
        userId,
        mapper.signal,
        mapper.normalize(raw),
        'conversation_analysis'
      );
    }
  }
}
