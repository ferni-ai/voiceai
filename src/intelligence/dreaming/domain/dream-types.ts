/**
 * Pure domain types, idempotency key builders, and strict zero-PII runtime parsers
 * for the 3-cadence Dreaming Engine (`micro`, `nightly`, `weekly`) and its
 * `bogle_users/{uid}/dream_runs/{runId}` audit records (Wave 5, PR 5.1).
 *
 * Pure domain module: zero Firestore, vendor SDK, or env-flag imports.
 *
 * @module intelligence/dreaming/domain/dream-types
 */

import { createHash } from 'node:crypto';

export const DREAM_SCHEMA_VERSION = 1 as const;

export const DREAM_CADENCES = ['micro', 'nightly', 'weekly'] as const;
export type DreamCadence = (typeof DREAM_CADENCES)[number];
const CADENCE_SET: ReadonlySet<string> = new Set(DREAM_CADENCES);

export const DREAM_RUN_STATUSES = ['completed', 'skipped', 'failed'] as const;
export type DreamRunStatus = (typeof DREAM_RUN_STATUSES)[number];
const STATUS_SET: ReadonlySet<string> = new Set(DREAM_RUN_STATUSES);

export const DREAM_SKIP_REASONS = [
  'flag_off',
  'not_member',
  'erased',
  'crisis_active',
  'minor_care_hold',
  'forgotten_generation_bumped',
  'forgotten_unreadable',
  'user_opted_out',
  'duplicate_period',
  'outside_local_window',
  'safety_unreadable',
] as const;
export type DreamSkipReason = (typeof DREAM_SKIP_REASONS)[number];
const SKIP_REASON_SET: ReadonlySet<string> = new Set(DREAM_SKIP_REASONS);

export const DREAM_DOMAINS = [
  'general',
  'people',
  'dates',
  'health',
  'money',
  'practice',
  'work',
] as const;
export type DreamDomain = (typeof DREAM_DOMAINS)[number];

/** Strictly numeric non-negative counters persisted in `dream_runs` (zero PII). */
export interface DreamRunCounts {
  readonly claimsReplayed: number;
  readonly hyperedgesProcessed: number;
  readonly entityLinksUpdated: number;
  readonly cueTriggersExtracted: number;
  readonly egoPatchesEmitted: number;
  readonly episodesReplayed: number;
  readonly contradictionsDetected: number;
  readonly contradictionsHealed: number;
  readonly crossDomainLinksFound: number;
  readonly prewarmsTriggered: number;
  readonly trajectoryShiftsFound: number;
  readonly motifsDetected: number;
  readonly goalMomentumUpdated: number;
  readonly conceptHooksInvoked: number;
}

export const EMPTY_DREAM_COUNTS: DreamRunCounts = {
  claimsReplayed: 0,
  hyperedgesProcessed: 0,
  entityLinksUpdated: 0,
  cueTriggersExtracted: 0,
  egoPatchesEmitted: 0,
  episodesReplayed: 0,
  contradictionsDetected: 0,
  contradictionsHealed: 0,
  crossDomainLinksFound: 0,
  prewarmsTriggered: 0,
  trajectoryShiftsFound: 0,
  motifsDetected: 0,
  goalMomentumUpdated: 0,
  conceptHooksInvoked: 0,
};

export function createDreamRunCounts(partial: Partial<DreamRunCounts> = {}): DreamRunCounts {
  return { ...EMPTY_DREAM_COUNTS, ...partial };
}

/**
 * Zero-PII persisted audit record under `bogle_users/{uid}/dream_runs/{runId}`.
 * NEVER contains raw names, transcripts, summaries, claim values, or error messages.
 */
export interface DreamRunRecord {
  readonly v: typeof DREAM_SCHEMA_VERSION;
  readonly runId: string;
  readonly userId: string;
  readonly cadence: DreamCadence;
  readonly periodKey: string;
  readonly status: DreamRunStatus;
  readonly skipReason: DreamSkipReason | null;
  readonly errorName: string | null;
  readonly startedAt: string;
  readonly completedAt: string;
  readonly durationMs: number;
  readonly counts: DreamRunCounts;
}

const RUN_ID_RE = /^drn_[a-f0-9]{24}$/;
const MICRO_PERIOD_RE = /^micro:[A-Za-z0-9._-]{1,120}$/;
const NIGHTLY_PERIOD_RE = /^nightly:(\d{4}-\d{2}-\d{2})$/;
const WEEKLY_PERIOD_RE = /^weekly:(\d{4})-W(0[1-9]|[1-4]\d|5[0-3])$/;
const SAFE_ERROR_NAME_RE = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const UID_RE = /^[\w:.@+-]{1,200}$/;

const COUNT_KEYS = Object.keys(EMPTY_DREAM_COUNTS) as ReadonlyArray<keyof DreamRunCounts>;
const COUNT_KEY_SET: ReadonlySet<string> = new Set(COUNT_KEYS);
const RECORD_KEYS = new Set([
  'v',
  'userId',
  'cadence',
  'periodKey',
  'status',
  'skipReason',
  'errorName',
  'startedAt',
  'completedAt',
  'durationMs',
  'counts',
]);

type PlainObject = Record<string, unknown>;
const isPlainObject = (v: unknown): v is PlainObject =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const hasOnlyKeys = (obj: PlainObject, allowed: ReadonlySet<string>): boolean =>
  Object.keys(obj).every((k) => allowed.has(k));
const isNonNegInt = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const isIsoTimestamp = (v: unknown): v is string =>
  typeof v === 'string' && v.includes('T') && !Number.isNaN(Date.parse(v));

function isValidCalendarDay(day: string): boolean {
  const parsed = Date.parse(`${day}T00:00:00.000Z`);
  return !Number.isNaN(parsed) && new Date(parsed).toISOString().slice(0, 10) === day;
}

export function isValidDreamRunId(value: unknown): value is string {
  return typeof value === 'string' && RUN_ID_RE.test(value);
}

/** Validates period keys: `micro:<callId>`, `nightly:YYYY-MM-DD`, `weekly:YYYY-Www`. */
export function isValidPeriodKey(cadence: DreamCadence, periodKey: unknown): periodKey is string {
  if (typeof periodKey !== 'string') return false;
  if (cadence === 'micro') return MICRO_PERIOD_RE.test(periodKey);
  if (cadence === 'nightly') {
    const match = NIGHTLY_PERIOD_RE.exec(periodKey);
    return match !== null && isValidCalendarDay(match[1]!);
  }
  return WEEKLY_PERIOD_RE.test(periodKey);
}

/** Builds a validated idempotent period key for a cadence, or null if invalid. */
export function buildPeriodKey(cadence: DreamCadence, rawSuffix: string): string | null {
  const candidate = rawSuffix.startsWith(`${cadence}:`) ? rawSuffix : `${cadence}:${rawSuffix}`;
  return isValidPeriodKey(cadence, candidate) ? candidate : null;
}

/** Deterministic opaque document ID for `(cadence, uid, periodKey)` idempotency. */
export function deriveDreamRunId(cadence: DreamCadence, userId: string, periodKey: string): string {
  const hash = createHash('sha256')
    .update(`${cadence}|${userId}|${periodKey}`)
    .digest('hex')
    .slice(0, 24);
  return `drn_${hash}`;
}

/** Extracts a bounded, PII-free error class name (never logs or persists `error.message`). */
export function sanitizeErrorName(error: unknown): string {
  if (error instanceof Error && SAFE_ERROR_NAME_RE.test(error.name)) {
    return error.name;
  }
  if (
    isPlainObject(error) &&
    typeof error.name === 'string' &&
    SAFE_ERROR_NAME_RE.test(error.name)
  ) {
    return error.name;
  }
  return 'UnknownError';
}

function parseCounts(raw: unknown): DreamRunCounts | null {
  if (!isPlainObject(raw) || !hasOnlyKeys(raw, COUNT_KEY_SET)) return null;
  if (Object.keys(raw).length !== COUNT_KEYS.length) return null;
  for (const key of COUNT_KEYS) {
    if (!isNonNegInt(raw[key])) return null;
  }
  return {
    claimsReplayed: raw.claimsReplayed as number,
    hyperedgesProcessed: raw.hyperedgesProcessed as number,
    entityLinksUpdated: raw.entityLinksUpdated as number,
    cueTriggersExtracted: raw.cueTriggersExtracted as number,
    egoPatchesEmitted: raw.egoPatchesEmitted as number,
    episodesReplayed: raw.episodesReplayed as number,
    contradictionsDetected: raw.contradictionsDetected as number,
    contradictionsHealed: raw.contradictionsHealed as number,
    crossDomainLinksFound: raw.crossDomainLinksFound as number,
    prewarmsTriggered: raw.prewarmsTriggered as number,
    trajectoryShiftsFound: raw.trajectoryShiftsFound as number,
    motifsDetected: raw.motifsDetected as number,
    goalMomentumUpdated: raw.goalMomentumUpdated as number,
    conceptHooksInvoked: raw.conceptHooksInvoked as number,
  };
}

/** Strict runtime parser for stored `dream_runs` documents. Returns `null` on invalid/extra fields. */
export function toDreamRunRecord(runId: string, data: unknown): DreamRunRecord | null {
  if (!isValidDreamRunId(runId) || !isPlainObject(data) || !hasOnlyKeys(data, RECORD_KEYS)) {
    return null;
  }
  if (data.v !== DREAM_SCHEMA_VERSION) return null;
  if (typeof data.userId !== 'string' || !UID_RE.test(data.userId) || data.userId.includes('..')) {
    return null;
  }
  if (typeof data.cadence !== 'string' || !CADENCE_SET.has(data.cadence)) return null;
  const cadence = data.cadence as DreamCadence;
  if (!isValidPeriodKey(cadence, data.periodKey)) return null;
  if (typeof data.status !== 'string' || !STATUS_SET.has(data.status)) return null;
  const status = data.status as DreamRunStatus;

  const skipReason =
    data.skipReason === null
      ? null
      : typeof data.skipReason === 'string' && SKIP_REASON_SET.has(data.skipReason)
        ? (data.skipReason as DreamSkipReason)
        : undefined;
  if (skipReason === undefined) return null;
  if (status === 'skipped' && skipReason === null) return null;
  if (status !== 'skipped' && skipReason !== null) return null;

  const errorName =
    data.errorName === null
      ? null
      : typeof data.errorName === 'string' && SAFE_ERROR_NAME_RE.test(data.errorName)
        ? data.errorName
        : undefined;
  if (errorName === undefined) return null;
  if (status === 'failed' && errorName === null) return null;
  if (status !== 'failed' && errorName !== null) return null;

  if (!isIsoTimestamp(data.startedAt) || !isIsoTimestamp(data.completedAt)) return null;
  if (Date.parse(data.completedAt) < Date.parse(data.startedAt)) return null;
  if (!isNonNegInt(data.durationMs)) return null;

  const counts = parseCounts(data.counts);
  if (!counts) return null;

  return {
    v: DREAM_SCHEMA_VERSION,
    runId,
    userId: data.userId,
    cadence,
    periodKey: data.periodKey,
    status,
    skipReason,
    errorName,
    startedAt: data.startedAt,
    completedAt: data.completedAt,
    durationMs: data.durationMs,
    counts,
  };
}
