/** Zero-PII schema constants and validator for Life-Outcome Ledger payloads. */
export const OUTCOME_HORIZONS = [30, 90, 365] as const;
export type OutcomeHorizonDays = (typeof OUTCOME_HORIZONS)[number];

export const OUTCOME_DOMAINS = [
  'sleep_hrv',
  'financial_stability',
  'focus_commitments',
  'habit_durability',
  'wellbeing_checkin',
] as const;
export type OutcomeDomain = (typeof OUTCOME_DOMAINS)[number];

export const OUTCOME_SOURCES = [
  'healthkit',
  'oura',
  'plaid',
  'calendar',
  'habits',
  'micro_checkin',
  'follow_through',
] as const;
export type OutcomeSource = (typeof OUTCOME_SOURCES)[number];

export type CohortArm = 'control' | 'treatment';

export type OutcomeRejectReason =
  | 'invalid_user_id'
  | 'disallowed_or_pii_field'
  | 'invalid_enum'
  | 'invalid_numeric'
  | 'invalid_timestamp'
  | 'invalid_entry_id';

export interface OutcomeEntryInput {
  readonly userId: string;
  readonly entryId?: string;
  readonly domain: OutcomeDomain;
  readonly horizonDays: OutcomeHorizonDays;
  readonly source: OutcomeSource;
  readonly baselineValue: number;
  readonly currentValue: number;
  readonly delta?: number;
  readonly sampleDays: number;
  readonly recordedAt: string;
  readonly wellbeingScore?: number;
  readonly socialVitalityScore?: number;
  readonly cohortArm?: CohortArm;
  readonly consented: boolean;
  readonly minorHeld: boolean;
}

export interface StoredOutcomeEntry {
  readonly entryId: string;
  readonly domain: OutcomeDomain;
  readonly horizonDays: OutcomeHorizonDays;
  readonly source: OutcomeSource;
  readonly baselineValue: number;
  readonly currentValue: number;
  readonly delta: number;
  readonly sampleDays: number;
  readonly recordedAt: string;
  readonly wellbeingScore?: number;
  readonly socialVitalityScore?: number;
  readonly cohortArm?: CohortArm;
  readonly schemaVersion: 1;
}

export const DOMAIN_SET: ReadonlySet<string> = new Set(OUTCOME_DOMAINS);
export const SOURCE_SET: ReadonlySet<string> = new Set(OUTCOME_SOURCES);
export const HORIZON_SET: ReadonlySet<number> = new Set(OUTCOME_HORIZONS);
const ARM_SET: ReadonlySet<string> = new Set(['control', 'treatment']);
const ALLOWED_INPUT_KEYS: ReadonlySet<string> = new Set([
  'userId',
  'entryId',
  'domain',
  'horizonDays',
  'source',
  'baselineValue',
  'currentValue',
  'delta',
  'sampleDays',
  'recordedAt',
  'wellbeingScore',
  'socialVitalityScore',
  'cohortArm',
  'consented',
  'minorHeld',
]);

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2}))?$/;
const ENTRY_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const EMAIL_RE = /\S+@\S+\.\S+/;
const PHONE_RE = /(?:^|\D)(?:\+?1[-.\s]?)?(?:\(\d{3}\)|\d{3})?[-.\s]?\d{3}[-.\s]\d{4}(?:\D|$)/;

const hasPiiText = (v: unknown): boolean =>
  typeof v === 'string' && (EMAIL_RE.test(v) || PHONE_RE.test(v));

export function isValidUserId(userId: string): boolean {
  if (!userId || !userId.trim()) return false;
  if (userId.includes('/') || userId === '.' || userId === '..') return false;
  return !EMAIL_RE.test(userId) && !PHONE_RE.test(userId);
}

export const isBoundedScore = (v: number | undefined): boolean =>
  v === undefined || (Number.isFinite(v) && v >= 1 && v <= 5);

function hasAllowedFieldsOnly(input: OutcomeEntryInput): boolean {
  for (const [k, v] of Object.entries(input)) {
    if (!ALLOWED_INPUT_KEYS.has(k) || (k !== 'userId' && hasPiiText(v))) return false;
  }
  return true;
}

function hasValidEnums(i: OutcomeEntryInput): boolean {
  return (
    DOMAIN_SET.has(i.domain) &&
    SOURCE_SET.has(i.source) &&
    HORIZON_SET.has(i.horizonDays) &&
    (i.cohortArm === undefined || ARM_SET.has(i.cohortArm))
  );
}

function hasValidNumerics(i: OutcomeEntryInput, delta: number): boolean {
  return (
    Number.isFinite(i.baselineValue) &&
    Number.isFinite(i.currentValue) &&
    Number.isFinite(delta) &&
    Number.isInteger(i.sampleDays) &&
    i.sampleDays >= 1 &&
    isBoundedScore(i.wellbeingScore) &&
    isBoundedScore(i.socialVitalityScore)
  );
}

export function validateAndSanitizeOutcome(
  input: OutcomeEntryInput
):
  | { readonly ok: true; readonly entry: StoredOutcomeEntry }
  | { readonly ok: false; readonly reason: OutcomeRejectReason } {
  if (!hasAllowedFieldsOnly(input)) return { ok: false, reason: 'disallowed_or_pii_field' };
  if (!isValidUserId(input.userId)) return { ok: false, reason: 'invalid_user_id' };
  if (!hasValidEnums(input)) return { ok: false, reason: 'invalid_enum' };
  if (!ISO_DATE_RE.test(input.recordedAt) || Number.isNaN(Date.parse(input.recordedAt))) {
    return { ok: false, reason: 'invalid_timestamp' };
  }
  const delta = input.delta !== undefined ? input.delta : input.currentValue - input.baselineValue;
  if (!hasValidNumerics(input, delta)) return { ok: false, reason: 'invalid_numeric' };

  const entryId =
    input.entryId ?? `${input.domain}_${input.horizonDays}d_${input.recordedAt.slice(0, 10)}`;
  if (!ENTRY_ID_RE.test(entryId) || hasPiiText(entryId)) {
    return { ok: false, reason: 'invalid_entry_id' };
  }
  return {
    ok: true,
    entry: {
      entryId,
      domain: input.domain,
      horizonDays: input.horizonDays,
      source: input.source,
      baselineValue: input.baselineValue,
      currentValue: input.currentValue,
      delta,
      sampleDays: input.sampleDays,
      recordedAt: input.recordedAt,
      ...(input.wellbeingScore !== undefined ? { wellbeingScore: input.wellbeingScore } : {}),
      ...(input.socialVitalityScore !== undefined
        ? { socialVitalityScore: input.socialVitalityScore }
        : {}),
      ...(input.cohortArm !== undefined ? { cohortArm: input.cohortArm } : {}),
      schemaVersion: 1,
    },
  };
}
