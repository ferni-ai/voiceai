/**
 * Strict schema types, flag guards, and parser for Apple Health v2 (`APPLE_HEALTH_V2`, W7)
 * & Whoop (`WELLNESS_SIGNALS`, W6) summary-only daily totals.
 *
 * Enforces zero raw health samples and zero source/device metadata (`sourceName`, `sources`,
 * `sourceId`, `deviceName`). Pure domain/port module: zero Firestore imports.
 *
 * @module memory/ontology/ports/wellness-schema
 */

import { flagOn, type Env } from '../../../config/env-flag.js';
import { isCalendarDay } from '../domain/ids.js';

export const APPLE_HEALTH_RETENTION_DAYS = 35;

const RAW_SAMPLE_KEYS = new Set([
  'samples',
  'rawSamples',
  'sleep',
  'heartRate',
  'hrv',
  'workouts',
  'mindfulness',
]);
const FORBIDDEN_META_KEYS = new Set(['sourceName', 'sources', 'sourceId', 'deviceName']);
const ALLOWED_DAILY_KEYS = new Set([
  'date',
  'asleepMinutes',
  'inBedMinutes',
  'bedtimeSlot15m',
  'wakeSlot15m',
  'steps',
  'workoutCount',
  'workoutMinutes',
  'workoutCoarseTypes',
  'restingHeartRateBpm',
  'mindfulMinutes',
]);

/** W7 summary-only daily record stored under `apple_health_data/{uid}/daily/{date}`. */
export interface AppleHealthDailyTotals {
  readonly date: string;
  readonly asleepMinutes: number | null;
  readonly inBedMinutes: number | null;
  readonly bedtimeSlot15m: string | null;
  readonly wakeSlot15m: string | null;
  readonly steps: number | null;
  readonly workoutCount: number | null;
  readonly workoutMinutes: number | null;
  readonly workoutCoarseTypes: readonly string[];
  readonly restingHeartRateBpm: number | null;
  readonly mindfulMinutes: number | null;
}

export interface WhoopDailyTotals {
  readonly date: string;
  readonly asleepMinutes: number | null;
  readonly recoveryScore: number | null;
  readonly restingHeartRateBpm: number | null;
  readonly strain: number | null;
}

/** Storage port for `apple_health_data/{uid}/daily/{date}` (rolling 35-day summary totals). */
export interface AppleHealthDailyStorePort {
  readonly writeDailyTotals: (userId: string, day: AppleHealthDailyTotals) => Promise<void>;
  readonly listDailyTotals: (
    userId: string,
    opts?: { readonly maxDays?: number }
  ) => Promise<readonly AppleHealthDailyTotals[]>;
  /** Deletes 100% of `apple_health_data/{uid}/daily` documents and returns count deleted. */
  readonly deleteAllDailyTotals: (userId: string) => Promise<number>;
  /** Read-back count of remaining documents in `apple_health_data/{uid}/daily`. */
  readonly countDailyTotals: (userId: string) => Promise<number>;
  /** Removes daily documents older than `cutoffDate` (YYYY-MM-DD). */
  readonly pruneOlderThan: (userId: string, cutoffDate: string) => Promise<number>;
}

/** Read-only daily summary port for Whoop (`W6`). */
export interface WhoopDailyStorePort {
  readonly listDailyTotals: (
    userId: string,
    opts?: { readonly maxDays?: number }
  ) => Promise<readonly WhoopDailyTotals[]>;
}

export type WellnessSignalKind =
  | 'sleep_deficit_3d'
  | 'mindful_streak'
  | 'resting_hr_elevated'
  | 'activity_dip_3d';

export interface DerivedWellnessSignal {
  readonly kind: WellnessSignalKind;
  readonly source: 'apple_health' | 'whoop' | 'combined';
  readonly trendWords: string;
  readonly baselineDelta: number;
  readonly windowDays: number;
  readonly ephemeral: true;
}

export type DailyTotalsParseResult =
  | { readonly ok: true; readonly day: AppleHealthDailyTotals }
  | {
      readonly ok: false;
      readonly reason: 'raw_samples_forbidden' | 'source_metadata_forbidden' | 'invalid_schema';
    };

export function appleHealthV2Enabled(env: Env = process.env): boolean {
  return flagOn('APPLE_HEALTH_V2', env);
}

export function wellnessSignalsEnabled(env: Env = process.env): boolean {
  return flagOn('WELLNESS_SIGNALS', env);
}

const isNullableNonNeg = (v: unknown, max: number): v is number | null =>
  v === null || (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max);
const SLOT_15M_RE = /^(?:[01]\d|2[0-3]):(?:00|15|30|45)$/;
const isNullableSlot = (v: unknown): v is string | null =>
  v === null || (typeof v === 'string' && SLOT_15M_RE.test(v));

/** Strict W7 parser: rejects raw samples, source names, device names, and unknown keys. */
export function parseAppleHealthV2DailyTotals(raw: unknown): DailyTotalsParseResult {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, reason: 'invalid_schema' };
  }
  const obj = raw as Record<string, unknown>;
  const keys = Object.keys(obj);
  if (keys.some((k) => RAW_SAMPLE_KEYS.has(k))) return { ok: false, reason: 'raw_samples_forbidden' };
  if (keys.some((k) => FORBIDDEN_META_KEYS.has(k))) {
    return { ok: false, reason: 'source_metadata_forbidden' };
  }
  if (!keys.every((k) => ALLOWED_DAILY_KEYS.has(k))) return { ok: false, reason: 'invalid_schema' };
  if (!isCalendarDay(obj.date)) return { ok: false, reason: 'invalid_schema' };

  const asleepMinutes = obj.asleepMinutes ?? null;
  const inBedMinutes = obj.inBedMinutes ?? null;
  const bedtimeSlot15m = obj.bedtimeSlot15m ?? null;
  const wakeSlot15m = obj.wakeSlot15m ?? null;
  const steps = obj.steps ?? null;
  const workoutCount = obj.workoutCount ?? null;
  const workoutMinutes = obj.workoutMinutes ?? null;
  const restingHeartRateBpm = obj.restingHeartRateBpm ?? null;
  const mindfulMinutes = obj.mindfulMinutes ?? null;
  const coarse = obj.workoutCoarseTypes ?? [];

  if (
    !isNullableNonNeg(asleepMinutes, 1440) ||
    !isNullableNonNeg(inBedMinutes, 1440) ||
    !isNullableSlot(bedtimeSlot15m) ||
    !isNullableSlot(wakeSlot15m) ||
    !isNullableNonNeg(steps, 200_000) ||
    !isNullableNonNeg(workoutCount, 50) ||
    !isNullableNonNeg(workoutMinutes, 1440) ||
    !isNullableNonNeg(restingHeartRateBpm, 220) ||
    !isNullableNonNeg(mindfulMinutes, 1440) ||
    !Array.isArray(coarse) ||
    !coarse.every((c) => typeof c === 'string' && c.trim().length > 0 && c.length <= 40)
  ) {
    return { ok: false, reason: 'invalid_schema' };
  }

  return {
    ok: true,
    day: {
      date: obj.date,
      asleepMinutes,
      inBedMinutes,
      bedtimeSlot15m,
      wakeSlot15m,
      steps,
      workoutCount,
      workoutMinutes,
      workoutCoarseTypes: coarse.map((c) => c.trim().toLowerCase()),
      restingHeartRateBpm,
      mindfulMinutes,
    },
  };
}
