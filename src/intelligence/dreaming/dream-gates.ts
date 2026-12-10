/**
 * Fail-closed safety, flag, local-window, and idempotency gates for the
 * 3-cadence Dreaming Engine (Wave 5, PR 5.1).
 *
 * Pure use-case/gate module: zero Firestore or vendor SDK imports.
 * Zero-PII structured logs only (`uid`, `cadence`, `periodKey`, `reason`, `errorName`).
 *
 * @module intelligence/dreaming/dream-gates
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { namesNoAccount } from '../../utils/synthetic-user.js';
import {
  deriveDreamRunId,
  sanitizeErrorName,
  type DreamCadence,
  type DreamRunRecord,
  type DreamSkipReason,
} from './domain/dream-types.js';
import type { DreamRunsStore, DreamSafetyPort } from './ports/dream-ports.js';

const log = createLogger({ module: 'dream-gates' });

const UID_RE = /^[\w:.@+-]{1,200}$/;

/** Inclusive start hour and exclusive end hour for Deep Nightly Dream in caller-local time. */
export const NIGHTLY_WINDOW_START_HOUR = 2;
export const NIGHTLY_WINDOW_END_HOUR = 4;

/** True only when `FERNI_DREAMING` is explicitly enabled. Off by default. */
export function dreamingEnabled(env: Env = process.env): boolean {
  return flagOn('FERNI_DREAMING', env);
}

/** True only for a real member account ID (rejects placeholders, anon:, onbehalf:, traversal). */
export function isValidDreamMemberId(userId: string): boolean {
  return UID_RE.test(userId) && !userId.includes('..') && !namesNoAccount(userId);
}

export type SafetyGateOutcome =
  | { readonly allowed: true; readonly forgetGeneration: number }
  | { readonly allowed: false; readonly reason: DreamSkipReason };

export interface SafetyGateOptions {
  readonly expectedForgetGeneration?: number;
}

/**
 * Evaluates all safety & forget preconditions fail-closed before any cadence runs.
 * Any missing boolean, unreadable forget generation, or port exception blocks execution.
 */
export async function evaluateSafetyGate(
  safetyPort: DreamSafetyPort,
  userId: string,
  opts: SafetyGateOptions = {}
): Promise<SafetyGateOutcome> {
  try {
    const state = await safetyPort.readSafetyState(userId);
    if (state.isAccountErased !== false) {
      log.info({ uid: userId, reason: 'erased' }, 'Dream gate blocked');
      return { allowed: false, reason: 'erased' };
    }
    if (state.isMinorHoldActive !== false) {
      log.info({ uid: userId, reason: 'minor_care_hold' }, 'Dream gate blocked');
      return { allowed: false, reason: 'minor_care_hold' };
    }
    if (state.isCrisisActive !== false) {
      log.info({ uid: userId, reason: 'crisis_active' }, 'Dream gate blocked');
      return { allowed: false, reason: 'crisis_active' };
    }
    if (state.isUserOptedOut !== false) {
      log.info({ uid: userId, reason: 'user_opted_out' }, 'Dream gate blocked');
      return { allowed: false, reason: 'user_opted_out' };
    }
    if (
      state.forgetGeneration === null ||
      !Number.isSafeInteger(state.forgetGeneration) ||
      state.forgetGeneration < 0
    ) {
      log.warn({ uid: userId, reason: 'forgotten_unreadable' }, 'Dream gate blocked');
      return { allowed: false, reason: 'forgotten_unreadable' };
    }
    if (
      opts.expectedForgetGeneration !== undefined &&
      state.forgetGeneration !== opts.expectedForgetGeneration
    ) {
      log.info({ uid: userId, reason: 'forgotten_generation_bumped' }, 'Dream gate blocked');
      return { allowed: false, reason: 'forgotten_generation_bumped' };
    }
    return { allowed: true, forgetGeneration: state.forgetGeneration };
  } catch (error: unknown) {
    log.warn(
      { uid: userId, reason: 'safety_unreadable', errorName: sanitizeErrorName(error) },
      'Dream safety state unreadable; failing closed'
    );
    return { allowed: false, reason: 'safety_unreadable' };
  }
}

export type IdempotencyCheckResult =
  | { readonly duplicate: false; readonly runId: string }
  | { readonly duplicate: true; readonly runId: string; readonly existingRun: DreamRunRecord };

/**
 * Checks whether `(cadence, userId, periodKey)` already completed, preventing
 * duplicate execution or double writes on Cloud Scheduler retries.
 */
export async function checkDreamIdempotency(
  runsStore: DreamRunsStore,
  userId: string,
  cadence: DreamCadence,
  periodKey: string
): Promise<IdempotencyCheckResult> {
  const runId = deriveDreamRunId(cadence, userId, periodKey);
  const existing = await runsStore.getById(userId, runId);
  if (existing !== null && existing.status === 'completed') {
    log.info(
      { uid: userId, runId, cadence, periodKey, reason: 'duplicate_period' },
      'Dream run already completed'
    );
    return { duplicate: true, runId, existingRun: existing };
  }
  return { duplicate: false, runId };
}

export interface LocalWindowCheck {
  readonly inWindow: boolean;
  readonly localHour: number | null;
}

/**
 * Enforces the Deep Nightly Dream caller-local `02:00-04:00` execution window.
 * Fails closed (`inWindow: false`) when timezone is missing or invalid IANA ID.
 */
export function isWithinNightlyLocalWindow(
  now: Date,
  callerTimeZone: string | null | undefined
): LocalWindowCheck {
  if (!callerTimeZone || callerTimeZone.trim().length === 0) {
    return { inWindow: false, localHour: null };
  }
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: callerTimeZone,
      hour: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(now);
    const hourPart = parts.find((p) => p.type === 'hour')?.value;
    const hour = hourPart !== undefined ? Number.parseInt(hourPart, 10) : Number.NaN;
    if (!Number.isSafeInteger(hour) || hour < 0 || hour > 23) {
      return { inWindow: false, localHour: null };
    }
    return {
      inWindow: hour >= NIGHTLY_WINDOW_START_HOUR && hour < NIGHTLY_WINDOW_END_HOUR,
      localHour: hour,
    };
  } catch {
    return { inWindow: false, localHour: null };
  }
}
