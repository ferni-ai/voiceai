/**
 * Apple Health v2 (`APPLE_HEALTH_V2`, W7) & Whoop (`WELLNESS_SIGNALS`, W6)
 * summary-only daily totals ingestion, 14-day baseline trend signals, and verified
 * disconnect deletion (`100%` of `apple_health_data/{uid}/daily` docs).
 *
 * Privacy & purity invariants:
 * - Zero raw health samples or source/device metadata accepted.
 * - Zero writes to `bogle_users/{uid}/facts` (`persistedToFacts: 0`).
 * - Both `APPLE_HEALTH_V2` and `WELLNESS_SIGNALS` default to `off` (zero-read/zero-write).
 * - Pure port module: zero Firestore imports.
 *
 * @module memory/ontology/ports/wellness
 */

import type { Env } from '../../../config/env-flag.js';
import { createLogger } from '../../../utils/safe-logger.js';
import { isValidMemberUserId } from '../use-cases/entity-redirect.js';
import {
  APPLE_HEALTH_RETENTION_DAYS,
  appleHealthV2Enabled,
  parseAppleHealthV2DailyTotals,
  wellnessSignalsEnabled,
  type AppleHealthDailyStorePort,
  type AppleHealthDailyTotals,
  type DailyTotalsParseResult,
  type DerivedWellnessSignal,
  type WellnessSignalKind,
  type WhoopDailyStorePort,
  type WhoopDailyTotals,
} from './wellness-schema.js';

export {
  APPLE_HEALTH_RETENTION_DAYS,
  appleHealthV2Enabled,
  parseAppleHealthV2DailyTotals,
  wellnessSignalsEnabled,
};
export type {
  AppleHealthDailyStorePort,
  AppleHealthDailyTotals,
  DailyTotalsParseResult,
  DerivedWellnessSignal,
  WellnessSignalKind,
  WhoopDailyStorePort,
  WhoopDailyTotals,
};

const log = createLogger({ module: 'ontology-port-wellness' });
const BASELINE_MIN_DAYS = 4;

export type AppleHealthIngestResult =
  | {
      readonly ok: true;
      readonly storedDates: readonly string[];
      readonly prunedCount: number;
      readonly persistedToFacts: 0;
    }
  | {
      readonly ok: false;
      readonly reason:
        | 'disabled'
        | 'not_member'
        | 'minor_held'
        | 'raw_samples_forbidden'
        | 'source_metadata_forbidden'
        | 'invalid_schema';
      readonly persistedToFacts: 0;
    };

/** Ingests W7 summary-only daily totals into `apple_health_data/{uid}/daily` (0 fact writes). */
export async function ingestAppleHealthV2DailyTotals(
  store: AppleHealthDailyStorePort,
  userId: string,
  rawDays: readonly unknown[],
  opts: { readonly minorHeld?: boolean; readonly now?: Date } = {},
  env: Env = process.env
): Promise<AppleHealthIngestResult> {
  if (!appleHealthV2Enabled(env)) return { ok: false, reason: 'disabled', persistedToFacts: 0 };
  if (!isValidMemberUserId(userId)) return { ok: false, reason: 'not_member', persistedToFacts: 0 };
  if (opts.minorHeld) return { ok: false, reason: 'minor_held', persistedToFacts: 0 };
  if (
    !Array.isArray(rawDays) ||
    rawDays.length === 0 ||
    rawDays.length > APPLE_HEALTH_RETENTION_DAYS
  ) {
    return { ok: false, reason: 'invalid_schema', persistedToFacts: 0 };
  }

  const parsedDays: AppleHealthDailyTotals[] = [];
  for (const item of rawDays) {
    const parsed = parseAppleHealthV2DailyTotals(item);
    if (!parsed.ok) {
      log.warn({ uid: userId, reason: parsed.reason }, 'Rejected Apple Health v2 payload');
      return { ok: false, reason: parsed.reason, persistedToFacts: 0 };
    }
    parsedDays.push(parsed.day);
  }

  for (const day of parsedDays) {
    await store.writeDailyTotals(userId, day);
  }
  const now = opts.now ?? new Date();
  const cutoff = new Date(now.getTime() - APPLE_HEALTH_RETENTION_DAYS * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const prunedCount = await store.pruneOlderThan(userId, cutoff);

  log.info(
    { uid: userId, storedCount: parsedDays.length, prunedCount },
    'Stored Apple Health v2 daily totals'
  );
  return { ok: true, storedDates: parsedDays.map((d) => d.date), prunedCount, persistedToFacts: 0 };
}

export type AppleHealthDisconnectResult =
  | { readonly ok: true; readonly deletedCount: number; readonly remainingCount: 0 }
  | {
      readonly ok: false;
      readonly reason: 'disabled' | 'not_member' | 'remnants_remaining';
      readonly deletedCount: number;
      readonly remainingCount: number;
    };

/**
 * W7 disconnect handler: deletes 100% of `apple_health_data/{uid}/daily` docs and verifies
 * via mandatory read-back that `0` documents remain.
 */
export async function disconnectAppleHealthV2(
  store: AppleHealthDailyStorePort,
  userId: string,
  env: Env = process.env
): Promise<AppleHealthDisconnectResult> {
  if (!appleHealthV2Enabled(env)) {
    return { ok: false, reason: 'disabled', deletedCount: 0, remainingCount: 0 };
  }
  if (!isValidMemberUserId(userId)) {
    return { ok: false, reason: 'not_member', deletedCount: 0, remainingCount: 0 };
  }

  const deletedCount = await store.deleteAllDailyTotals(userId);
  const remainingCount = await store.countDailyTotals(userId);
  if (remainingCount > 0) {
    log.error(
      { uid: userId, deletedCount, remainingCount, reason: 'remnants_remaining' },
      'Apple Health v2 disconnect left daily totals behind'
    );
    return { ok: false, reason: 'remnants_remaining', deletedCount, remainingCount };
  }

  log.info({ uid: userId, deletedCount }, 'Apple Health v2 daily totals erased on disconnect');
  return { ok: true, deletedCount, remainingCount: 0 };
}

export type WellnessSignalsResult =
  | {
      readonly ok: true;
      readonly signals: readonly DerivedWellnessSignal[];
      readonly persistedToFacts: 0;
    }
  | {
      readonly ok: false;
      readonly reason: 'disabled' | 'not_member' | 'minor_held';
      readonly signals: readonly [];
      readonly persistedToFacts: 0;
    };

const meanOf = (nums: readonly number[]): number =>
  nums.reduce((sum, n) => sum + n, 0) / Math.max(1, nums.length);

/**
 * W6 read-time WellnessSignals computation over 14-day rolling Apple Health v2 / Whoop daily totals.
 * Produces qualitative trend phrasing without writing any health samples or metrics to `facts`.
 */
export async function readWellnessSignals(
  sources: {
    readonly appleHealth?: AppleHealthDailyStorePort;
    readonly whoop?: WhoopDailyStorePort;
  },
  userId: string,
  opts: { readonly minorHeld?: boolean } = {},
  env: Env = process.env
): Promise<WellnessSignalsResult> {
  if (!wellnessSignalsEnabled(env)) {
    return { ok: false, reason: 'disabled', signals: [], persistedToFacts: 0 };
  }
  if (!isValidMemberUserId(userId)) {
    return { ok: false, reason: 'not_member', signals: [], persistedToFacts: 0 };
  }
  if (opts.minorHeld) {
    return { ok: false, reason: 'minor_held', signals: [], persistedToFacts: 0 };
  }

  const ahDays = sources.appleHealth
    ? [...(await sources.appleHealth.listDailyTotals(userId, { maxDays: 14 }))]
    : [];
  const whoopDays = sources.whoop
    ? [...(await sources.whoop.listDailyTotals(userId, { maxDays: 14 }))]
    : [];

  const byDate = new Map<
    string,
    { asleep: number | null; rhr: number | null; mindful: number | null; steps: number | null }
  >();
  for (const d of ahDays) {
    byDate.set(d.date, {
      asleep: d.asleepMinutes,
      rhr: d.restingHeartRateBpm,
      mindful: d.mindfulMinutes,
      steps: d.steps,
    });
  }
  for (const w of whoopDays) {
    const prev = byDate.get(w.date);
    byDate.set(w.date, {
      asleep: prev?.asleep ?? w.asleepMinutes,
      rhr: prev?.rhr ?? w.restingHeartRateBpm,
      mindful: prev?.mindful ?? null,
      steps: prev?.steps ?? null,
    });
  }

  const ordered = [...byDate.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([, v]) => v);
  const source: DerivedWellnessSignal['source'] =
    ahDays.length > 0 && whoopDays.length > 0
      ? 'combined'
      : whoopDays.length > 0
        ? 'whoop'
        : 'apple_health';

  const signals: DerivedWellnessSignal[] = [];
  const sleepVals = ordered.map((d) => d.asleep).filter((v): v is number => v !== null);
  if (sleepVals.length >= BASELINE_MIN_DAYS) {
    const baseline = meanOf(sleepVals.slice(0, -3));
    const recent3 = sleepVals.slice(-3);
    if (recent3.every((v) => v <= baseline - 45)) {
      signals.push({
        kind: 'sleep_deficit_3d',
        source,
        trendWords: 'short sleep three nights',
        baselineDelta: Math.round(meanOf(recent3) - baseline),
        windowDays: sleepVals.length,
        ephemeral: true,
      });
    }
  }

  const mindfulVals = ordered.map((d) => d.mindful).filter((v): v is number => v !== null);
  const recentMindful = mindfulVals.slice(-3);
  if (recentMindful.length === 3 && recentMindful.every((m) => m >= 5)) {
    signals.push({
      kind: 'mindful_streak',
      source: 'apple_health',
      trendWords: 'steady mindfulness three days running',
      baselineDelta: Math.round(meanOf(recentMindful)),
      windowDays: mindfulVals.length,
      ephemeral: true,
    });
  }

  const rhrVals = ordered.map((d) => d.rhr).filter((v): v is number => v !== null);
  if (rhrVals.length >= BASELINE_MIN_DAYS) {
    const baseline = meanOf(rhrVals.slice(0, -2));
    const recent2 = rhrVals.slice(-2);
    if (recent2.every((v) => v >= baseline + 5)) {
      signals.push({
        kind: 'resting_hr_elevated',
        source,
        trendWords: 'resting heart rate running higher than usual',
        baselineDelta: Math.round(meanOf(recent2) - baseline),
        windowDays: rhrVals.length,
        ephemeral: true,
      });
    }
  }

  log.debug(
    { uid: userId, dayCount: ordered.length, signalCount: signals.length },
    'Computed read-time wellness signals'
  );
  return { ok: true, signals, persistedToFacts: 0 };
}
