/**
 * Wire 5 — W7 HealthKit daily-totals-only Source-Record Port contract.
 *
 * Enforces daily-totals-only aggregation within a rolling 35-day window and
 * fails closed if raw granular biometric samples are passed.
 *
 * @module memory/ontology/ports/wellness
 */

import { createLogger } from '../../../utils/safe-logger.js';
import type { SensorPortOutcome } from './types.js';

const log = createLogger({ module: 'WellnessSourcePort' });

const MAX_HEALTHKIT_WINDOW_DAYS = 35;

interface HealthKitDailyTotal {
  dateIso: string;
  steps?: number;
  sleepMinutes?: number;
  activeEnergyKcal?: number;
  restingHeartRateBpm?: number;
}

export interface HealthKitDailyTotalsInput {
  kind: 'healthkit_daily_totals';
  userId: string;
  observedAtIso: string;
  windowDays: number;
  dailyTotals: readonly HealthKitDailyTotal[];
  /** Rejects raw granular samples (W7: daily totals only). */
  containsRawSamples?: boolean;
}

export interface HealthKitDailyTotalsRecord {
  windowDays: number;
  dayCount: number;
  dailyTotals: readonly HealthKitDailyTotal[];
}

export function adaptHealthKitDailyTotals(
  input: HealthKitDailyTotalsInput
): SensorPortOutcome<'healthkit_daily_totals', HealthKitDailyTotalsRecord> {
  if (input.containsRawSamples === true) {
    log.warn(
      { event: 'SENSOR_PORT_REJECTED', kind: input.kind, reason: 'raw_samples_forbidden' },
      'HealthKit adapter rejected raw samples'
    );
    return { ok: false, reason: 'raw_samples_forbidden' };
  }
  if (
    !Number.isFinite(input.windowDays) ||
    input.windowDays <= 0 ||
    input.windowDays > MAX_HEALTHKIT_WINDOW_DAYS
  ) {
    log.warn(
      { event: 'SENSOR_PORT_REJECTED', kind: input.kind, reason: 'window_exceeds_35_days' },
      'HealthKit adapter rejected window outside 35-day cap'
    );
    return { ok: false, reason: 'window_exceeds_35_days' };
  }

  const trimmed = input.dailyTotals.slice(0, MAX_HEALTHKIT_WINDOW_DAYS);
  log.info(
    {
      event: 'SENSOR_PORT_ADAPTED',
      kind: input.kind,
      windowDays: input.windowDays,
      dayCount: trimmed.length,
    },
    'HealthKit daily totals adapted'
  );

  return {
    ok: true,
    record: {
      kind: 'healthkit_daily_totals',
      userId: input.userId,
      observedAtIso: input.observedAtIso,
      ephemeral: false,
      payload: {
        windowDays: input.windowDays,
        dayCount: trimmed.length,
        dailyTotals: trimmed,
      },
    },
  };
}
