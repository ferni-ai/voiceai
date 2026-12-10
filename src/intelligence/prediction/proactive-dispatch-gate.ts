/**
 * Unified fail-closed `ProactiveDispatchGate` across ALL proactive channels:
 * `pondering`, `commitment-push`, `outreach-jobs`, and `cue-waker`.
 *
 * Priority order (strict fail-closed):
 * 1. Hard blocks (`crisis_active`, `minor_care_hold`, `let_them_lead`,
 *    `user_opted_out`, `forgotten_source`, `focus_hold`) -> `suppress`
 * 2. Calibrated confidence floor (via Platt recalibration) -> `suppress`
 * 3. Anti-nagging budget (daily/weekly caps -> `suppress`) + exponential backoff
 *    (`baseCooldown * 2^(consecutiveDismissals)`, capped -> `defer`)
 * 4. Circadian `reachWindows` quiet-hours check -> `defer` to next open window
 *
 * Pure domain module: zero Firestore imports, zero raw PII in logs.
 *
 * @module intelligence/prediction/proactive-dispatch-gate
 */

import { createLogger } from '../../utils/safe-logger.js';
import { isValidTimeZone, wallTimeIn, zonedWallTimeToUtc } from '../../utils/time-zone.js';
import { isProactiveDispatchGateEnabled } from './flags.js';
import { calibrateProbability } from './outcome-calibrator.js';
import type {
  DispatchReasonCode,
  ProactiveBudgetState,
  ProactiveDispatchDecision,
  ProactiveDispatchRequest,
  ReachWindow,
} from './gate-types.js';

const log = createLogger({ module: 'proactive-dispatch-gate' });

export const DEFAULT_DAILY_CAP = 1;
export const DEFAULT_WEEKLY_CAP = 3;
export const DEFAULT_BASE_COOLDOWN_MS = 6 * 3_600_000;
export const DEFAULT_MAX_COOLDOWN_MS = 14 * 24 * 3_600_000;
export const DEFAULT_MIN_CALIBRATED_CONFIDENCE = 0.55;
export const DEFAULT_REACH_WINDOWS: readonly ReachWindow[] = [{ startHour: 8, endHour: 21 }];
const DAY_MS = 86_400_000;

/**
 * Exponential backoff after ignored/dismissed outreach:
 * `min(maxCooldownMs, baseCooldownMs * 2^consecutiveDismissals)` for `consecutiveDismissals > 0`.
 */
export function computeExponentialBackoffMs(
  consecutiveDismissals: number,
  baseCooldownMs: number = DEFAULT_BASE_COOLDOWN_MS,
  maxCooldownMs: number = DEFAULT_MAX_COOLDOWN_MS
): number {
  if (!Number.isFinite(consecutiveDismissals) || consecutiveDismissals <= 0) return 0;
  const safeBase = Math.max(1, baseCooldownMs);
  const safeMax = Math.max(safeBase, maxCooldownMs);
  return Math.min(safeMax, safeBase * Math.pow(2, Math.min(30, Math.floor(consecutiveDismissals))));
}

function hardBlockReason(req: ProactiveDispatchRequest): DispatchReasonCode | null {
  if (req.crisisActive === true || req.sensitivity === 'crisis_locked') return 'crisis_active';
  if (req.minorHold === true || req.sensitivity === 'minor_held') return 'minor_care_hold';
  if (req.letThemLead === true || req.sensitivity === 'let_them_lead') return 'let_them_lead';
  if (req.userOptedOut === true) return 'user_opted_out';
  if (req.hasForgottenSource === true) return 'forgotten_source';
  if (req.focusHold === true) return 'focus_hold';
  return null;
}

function validReachWindows(windows?: readonly ReachWindow[]): readonly ReachWindow[] {
  if (windows === undefined) return DEFAULT_REACH_WINDOWS;
  return windows.filter(
    (w) =>
      Number.isInteger(w.startHour) &&
      Number.isInteger(w.endHour) &&
      w.startHour >= 0 &&
      w.startHour <= 23 &&
      w.endHour >= 1 &&
      w.endHour <= 24 &&
      w.endHour > w.startHour
  );
}

const localDayOfWeek = (y: number, m: number, d: number): number =>
  new Date(Date.UTC(y, m - 1, d)).getUTCDay();

function addCalendarDays(y: number, m: number, d: number, delta: number) {
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return { year: dt.getUTCFullYear(), month: dt.getUTCMonth() + 1, day: dt.getUTCDate() };
}

function isInWindow(hour: number, dow: number, windows: readonly ReachWindow[]): boolean {
  return windows.some(
    (w) => hour >= w.startHour && hour < w.endHour && (!w.daysOfWeek || w.daysOfWeek.includes(dow))
  );
}

/** Find the earliest future UTC ISO timestamp when any reach window opens in `timeZone`. */
export function findNextReachWindowStart(
  now: Date,
  timeZone: string,
  windows: readonly ReachWindow[]
): string | null {
  if (windows.length === 0) return null;
  const wall = wallTimeIn(now, timeZone);
  const nowMs = now.getTime();
  let bestMs = Number.POSITIVE_INFINITY;

  for (let offset = 0; offset <= 8; offset++) {
    const day = addCalendarDays(wall.year, wall.month, wall.day, offset);
    const dow = localDayOfWeek(day.year, day.month, day.day);
    for (const w of windows) {
      if (w.daysOfWeek && !w.daysOfWeek.includes(dow)) continue;
      const ms = zonedWallTimeToUtc(
        { year: day.year, month: day.month, day: day.day, hour: w.startHour, minute: 0 },
        timeZone
      ).getTime();
      if (ms > nowMs && ms < bestMs) bestMs = ms;
    }
    if (Number.isFinite(bestMs)) break;
  }
  return Number.isFinite(bestMs) ? new Date(bestMs).toISOString() : null;
}

function sanitizeCap(cap: number | undefined, fallback: number): number {
  if (cap === undefined) return fallback;
  if (!Number.isFinite(cap) || cap < 0) return 0;
  return Math.floor(cap);
}

function checkBudget(
  budget: ProactiveBudgetState,
  nowMs: number,
  channel: ProactiveDispatchRequest['channel'],
  calibratedConfidence?: number
): ProactiveDispatchDecision | null {
  const dailyCap = sanitizeCap(budget.dailyCap, DEFAULT_DAILY_CAP);
  const weeklyCap = sanitizeCap(budget.weeklyCap, DEFAULT_WEEKLY_CAP);
  if (!Number.isFinite(budget.sentToday) || budget.sentToday >= dailyCap) {
    return { decision: 'suppress', reason: 'daily_cap_reached', channel, calibratedConfidence };
  }
  if (!Number.isFinite(budget.sentThisWeek) || budget.sentThisWeek >= weeklyCap) {
    return { decision: 'suppress', reason: 'weekly_cap_reached', channel, calibratedConfidence };
  }
  const backoffMs = computeExponentialBackoffMs(
    budget.consecutiveDismissals,
    budget.baseCooldownMs,
    budget.maxCooldownMs
  );
  if (backoffMs > 0 && budget.lastOutreachAt) {
    const lastMs = Date.parse(budget.lastOutreachAt);
    if (!Number.isNaN(lastMs) && nowMs < lastMs + backoffMs) {
      return {
        decision: 'defer',
        reason: 'backoff_active',
        channel,
        deferUntil: new Date(lastMs + backoffMs).toISOString(),
        calibratedConfidence,
        backoffMs,
      };
    }
  }
  return null;
}

function emit(
  decision: ProactiveDispatchDecision,
  predictionId?: string
): ProactiveDispatchDecision {
  log.debug(
    {
      channel: decision.channel,
      decision: decision.decision,
      reason: decision.reason,
      ...(decision.calibratedConfidence !== undefined
        ? { calibratedConfidence: decision.calibratedConfidence }
        : {}),
      ...(decision.backoffMs !== undefined ? { backoffMs: decision.backoffMs } : {}),
      ...(predictionId ? { predictionId } : {}),
    },
    'Proactive dispatch gate evaluated'
  );
  return decision;
}

/** Evaluate the unified fail-closed ProactiveDispatchGate for any proactive channel. */
export function evaluateProactiveDispatchGate(
  req: ProactiveDispatchRequest
): ProactiveDispatchDecision {
  const block = hardBlockReason(req);
  if (block !== null) {
    return emit({ decision: 'suppress', reason: block, channel: req.channel }, req.predictionId);
  }

  let calibratedConfidence: number | undefined;
  if (req.rawConfidence !== undefined) {
    if (!Number.isFinite(req.rawConfidence)) {
      return emit(
        { decision: 'suppress', reason: 'low_calibrated_confidence', channel: req.channel },
        req.predictionId
      );
    }
    calibratedConfidence = calibrateProbability(req.rawConfidence, req.platt);
    if (calibratedConfidence < (req.minCalibratedConfidence ?? DEFAULT_MIN_CALIBRATED_CONFIDENCE)) {
      return emit(
        {
          decision: 'suppress',
          reason: 'low_calibrated_confidence',
          channel: req.channel,
          calibratedConfidence,
        },
        req.predictionId
      );
    }
  }

  const nowMs = Date.parse(req.nowIso);
  const windows = validReachWindows(req.reachWindows);
  if (Number.isNaN(nowMs) || windows.length === 0) {
    return emit(
      {
        decision: 'suppress',
        reason: 'quiet_hours_circadian',
        channel: req.channel,
        calibratedConfidence,
      },
      req.predictionId
    );
  }

  if (req.budget) {
    const budgetDecision = checkBudget(req.budget, nowMs, req.channel, calibratedConfidence);
    if (budgetDecision) return emit(budgetDecision, req.predictionId);
  }

  const tz = req.timeZone && isValidTimeZone(req.timeZone) ? req.timeZone : 'UTC';
  const nowDate = new Date(nowMs);
  const wall = wallTimeIn(nowDate, tz);
  const dow = localDayOfWeek(wall.year, wall.month, wall.day);

  if (!isInWindow(wall.hour, dow, windows)) {
    const nextOpen = findNextReachWindowStart(nowDate, tz, windows);
    if (!nextOpen || Date.parse(nextOpen) - nowMs > 9 * DAY_MS) {
      return emit(
        {
          decision: 'suppress',
          reason: 'quiet_hours_circadian',
          channel: req.channel,
          calibratedConfidence,
        },
        req.predictionId
      );
    }
    return emit(
      {
        decision: 'defer',
        reason: 'quiet_hours_circadian',
        channel: req.channel,
        deferUntil: nextOpen,
        calibratedConfidence,
      },
      req.predictionId
    );
  }

  return emit(
    { decision: 'allow', reason: 'allowed', channel: req.channel, calibratedConfidence },
    req.predictionId
  );
}

/** Flag-gated wrapper: returns `null` immediately (strict zero-op) when `PROACTIVE_DISPATCH_GATE` is off. */
export function evaluateProactiveDispatchIfEnabled(
  req: ProactiveDispatchRequest,
  env: Record<string, string | undefined> = process.env
): ProactiveDispatchDecision | null {
  if (!isProactiveDispatchGateEnabled(env)) return null;
  return evaluateProactiveDispatchGate(req);
}
