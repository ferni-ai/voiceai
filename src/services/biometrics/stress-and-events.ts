/**
 * Biometric Stress Calculation & Event Detection
 *
 * Pure stress-level scoring from HRV/sleep/recovery signals and real-time
 * biometric threshold event detection + callback dispatch.
 *
 * @module services/biometrics/stress-and-events
 */

import { createLogger } from '../../utils/safe-logger.js';
import type {
  BiometricEvent,
  BiometricSnapshot,
  HRVData,
  RecoveryData,
  SleepData,
  StressLevel,
} from './types.js';

const log = createLogger({ module: 'Biometrics' });

export function calculateStressLevel(hrv: HRVData | null): StressLevel {
  if (!hrv) return 'unknown';

  // HRV deviation from baseline indicates stress
  if (hrv.deviationPercent <= -30) return 'elevated';
  if (hrv.deviationPercent <= -20) return 'high';
  if (hrv.deviationPercent <= -10) return 'moderate';
  return 'low';
}

export function calculateStressFromOura(
  sleep: SleepData | null,
  recovery: RecoveryData | null
): StressLevel {
  if (!sleep && !recovery) return 'unknown';

  let stressScore = 50; // Neutral

  if (sleep && sleep.qualityScore !== undefined) {
    if (sleep.qualityScore < 50) stressScore += 20;
    else if (sleep.qualityScore < 70) stressScore += 10;
    if (sleep.duration < 6) stressScore += 15;
  }

  if (recovery) {
    if (recovery.score < 50) stressScore += 20;
    else if (recovery.score < 70) stressScore += 10;
  }

  if (stressScore >= 80) return 'elevated';
  if (stressScore >= 65) return 'high';
  if (stressScore >= 50) return 'moderate';
  return 'low';
}

export function emitBiometricEvents(
  snapshot: BiometricSnapshot,
  callbacks: ReadonlySet<(event: BiometricEvent) => void>
): void {
  if (callbacks.size === 0) return;

  const events: BiometricEvent[] = [];

  if (snapshot.hrv && snapshot.hrv.deviationPercent <= -25) {
    events.push({
      type: 'hrv_spike',
      severity: snapshot.hrv.deviationPercent <= -35 ? 'alert' : 'warning',
      message: `HRV dropped ${Math.abs(snapshot.hrv.deviationPercent)}% below baseline`,
      data: { hrv: snapshot.hrv },
      timestamp: new Date(),
    });
  }

  if (
    snapshot.sleep &&
    snapshot.sleep.qualityScore !== undefined &&
    snapshot.sleep.qualityScore < 60
  ) {
    events.push({
      type: 'poor_sleep',
      severity: snapshot.sleep.qualityScore < 40 ? 'alert' : 'warning',
      message: `Sleep quality was ${snapshot.sleep.qualityScore}% (${snapshot.sleep.duration.toFixed(1)}h)`,
      data: { sleep: snapshot.sleep },
      timestamp: new Date(),
    });
  }

  if (snapshot.activity && snapshot.activity.hoursSinceActivity > 3) {
    events.push({
      type: 'sedentary',
      severity: 'info',
      message: `${snapshot.activity.hoursSinceActivity} hours since last activity`,
      data: { activity: snapshot.activity },
      timestamp: new Date(),
    });
  }

  if (snapshot.recovery && snapshot.recovery.score < 50) {
    events.push({
      type: 'recovery_low',
      severity: snapshot.recovery.score < 30 ? 'alert' : 'warning',
      message: `Recovery score is ${snapshot.recovery.score}%`,
      data: { recovery: snapshot.recovery },
      timestamp: new Date(),
    });
  }

  if (snapshot.stressLevel === 'elevated') {
    events.push({
      type: 'stress_elevated',
      severity: 'warning',
      message: 'Elevated stress detected from biometrics',
      data: { stressLevel: snapshot.stressLevel },
      timestamp: new Date(),
    });
  }

  for (const event of events) {
    for (const callback of callbacks) {
      try {
        callback(event);
      } catch (error) {
        log.error({ error: String(error) }, 'Event callback error');
      }
    }
  }
}
