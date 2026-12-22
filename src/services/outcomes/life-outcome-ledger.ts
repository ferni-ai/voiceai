/** Consent-gated, zero-PII 30/90/365-day Life-Outcome Ledger (`bogle_users/{uid}/life_outcomes`). */
import type { DocumentData, Firestore } from '@google-cloud/firestore';

import { flagOn, type Env } from '../../config/env-flag.js';
import { getDb, safeSet } from '../../utils/safe-firestore.js';
import { createLogger } from '../../utils/safe-logger.js';
import { bqEnv, bqHash } from '../analytics/bq-events.js';
import {
  buildCausalOutcomeBriefingNote,
  synthesizeCausalOutcomePolicy,
} from './causal-policy-adapter.js';
import {
  DOMAIN_SET,
  HORIZON_SET,
  OUTCOME_DOMAINS,
  OUTCOME_HORIZONS,
  OUTCOME_SOURCES,
  SOURCE_SET,
  isBoundedScore,
  isValidUserId,
  validateAndSanitizeOutcome,
  type CohortArm,
  type OutcomeDomain,
  type OutcomeEntryInput,
  type OutcomeHorizonDays,
  type OutcomeRejectReason,
  type OutcomeSource,
  type StoredOutcomeEntry,
} from './outcome-validator.js';

export {
  OUTCOME_DOMAINS,
  OUTCOME_HORIZONS,
  OUTCOME_SOURCES,
  type CohortArm,
  type OutcomeDomain,
  type OutcomeEntryInput,
  type OutcomeHorizonDays,
  type OutcomeRejectReason,
  type OutcomeSource,
  type StoredOutcomeEntry,
};

const log = createLogger({ module: 'life-outcome-ledger' });
export const LIFE_OUTCOMES_COLLECTION = 'bogle_users';
export const LIFE_OUTCOMES_SUBCOLLECTION = 'life_outcomes';

export interface LifeOutcomeBqRow {
  readonly event_ts: string;
  readonly env: 'prod' | 'dev' | 'unknown';
  readonly user_hash: string;
  readonly domain: OutcomeDomain;
  readonly horizon_days: OutcomeHorizonDays;
  readonly source: OutcomeSource;
  readonly baseline_value: number;
  readonly current_value: number;
  readonly delta: number;
  readonly sample_days: number;
  readonly wellbeing_score?: number;
  readonly social_vitality_score?: number;
  readonly cohort_arm?: CohortArm;
}

export type LifeOutcomeBqBuildResult =
  { readonly row: LifeOutcomeBqRow } | { readonly refused: string };
export type OutcomeBlockReason = 'flag_off' | 'minor_care_hold' | 'unconsented' | 'db_unavailable';

export type RecordOutcomeResult =
  | { readonly status: 'recorded'; readonly entry: StoredOutcomeEntry; readonly bqEmitted: boolean }
  | { readonly status: 'blocked'; readonly reason: OutcomeBlockReason }
  | { readonly status: 'rejected'; readonly reason: OutcomeRejectReason };

export interface RecordOutcomeOptions {
  readonly db?: Firestore;
  readonly env?: Env;
  readonly bqSink?: (row: LifeOutcomeBqRow) => Promise<void> | void;
}

function isValidBqEntry(e: StoredOutcomeEntry): boolean {
  return (
    Number.isFinite(e.baselineValue) &&
    Number.isFinite(e.currentValue) &&
    Number.isFinite(e.delta) &&
    Number.isFinite(e.sampleDays) &&
    e.sampleDays >= 1 &&
    isBoundedScore(e.wellbeingScore) &&
    isBoundedScore(e.socialVitalityScore)
  );
}

/** Pure zero-PII BigQuery row builder with HMAC-hashed `user_hash` and closed enum fields. */
export function buildLifeOutcomeBqRow(
  userId: string,
  entry: StoredOutcomeEntry,
  env: Env = process.env
): LifeOutcomeBqBuildResult {
  if (!isValidUserId(userId)) return { refused: 'invalid_user_id' };
  const enumOk =
    DOMAIN_SET.has(entry.domain) &&
    SOURCE_SET.has(entry.source) &&
    HORIZON_SET.has(entry.horizonDays);
  if (!enumOk) return { refused: 'invalid_enum' };
  if (!isValidBqEntry(entry)) return { refused: 'invalid_numeric' };
  const userHash = bqHash('user', userId, env);
  if (!userHash) return { refused: 'missing_hash_secret' };
  return {
    row: {
      event_ts: entry.recordedAt,
      env: bqEnv(env),
      user_hash: userHash,
      domain: entry.domain,
      horizon_days: entry.horizonDays,
      source: entry.source,
      baseline_value: entry.baselineValue,
      current_value: entry.currentValue,
      delta: entry.delta,
      sample_days: entry.sampleDays,
      ...(entry.wellbeingScore !== undefined ? { wellbeing_score: entry.wellbeingScore } : {}),
      ...(entry.socialVitalityScore !== undefined
        ? { social_vitality_score: entry.socialVitalityScore }
        : {}),
      ...(entry.cohortArm !== undefined ? { cohort_arm: entry.cohortArm } : {}),
    },
  };
}

const toDocumentData = (entry: StoredOutcomeEntry): DocumentData => ({ ...entry });

/** Records a consent-gated, zero-PII life-outcome delta under `bogle_users/{uid}/life_outcomes`. */
export async function recordLifeOutcome(
  input: OutcomeEntryInput,
  options: RecordOutcomeOptions = {}
): Promise<RecordOutcomeResult> {
  const env = options.env ?? process.env;
  if (!flagOn('LIFE_OUTCOME_LEDGER', env)) {
    log.info({ action: 'record_blocked', reason: 'flag_off' }, 'Life outcome ledger disabled');
    return { status: 'blocked', reason: 'flag_off' };
  }
  if (input.minorHeld === true) {
    log.info({ action: 'record_blocked', reason: 'minor_care_hold' }, 'Life outcome write held');
    return { status: 'blocked', reason: 'minor_care_hold' };
  }
  if (input.consented !== true) {
    log.info({ action: 'record_blocked', reason: 'unconsented' }, 'Life outcome write unconsented');
    return { status: 'blocked', reason: 'unconsented' };
  }
  const validated = validateAndSanitizeOutcome(input);
  if (!validated.ok) {
    log.warn({ action: 'record_rejected', reason: validated.reason }, 'Life outcome rejected');
    return { status: 'rejected', reason: validated.reason };
  }
  const db = options.db ?? getDb();
  if (!db) {
    log.warn({ action: 'record_blocked', reason: 'db_unavailable' }, 'Firestore unavailable');
    return { status: 'blocked', reason: 'db_unavailable' };
  }
  const docRef = db
    .collection(LIFE_OUTCOMES_COLLECTION)
    .doc(input.userId)
    .collection(LIFE_OUTCOMES_SUBCOLLECTION)
    .doc(validated.entry.entryId);
  await safeSet(docRef, toDocumentData(validated.entry));

  let bqEmitted = false;
  if (options.bqSink) {
    const built = buildLifeOutcomeBqRow(input.userId, validated.entry, env);
    if ('row' in built) {
      await options.bqSink(built.row);
      bqEmitted = true;
    } else {
      log.warn({ action: 'bq_row_refused', reason: built.refused }, 'BigQuery row refused');
    }
  }
  const causalPolicy = flagOn('CAUSAL_OUTCOME_POLICY', env)
    ? synthesizeCausalOutcomePolicy([validated.entry])
    : null;
  const causalNoteActive = buildCausalOutcomeBriefingNote([validated.entry], env) !== null;
  log.info(
    {
      action: 'recorded',
      domain: validated.entry.domain,
      horizonDays: validated.entry.horizonDays,
      source: validated.entry.source,
      bqEmitted,
      ...(causalPolicy
        ? {
            causalCandorLevel: causalPolicy.candorLevel,
            causalMomentumDomain: causalPolicy.momentumDomain,
            causalFrictionDomain: causalPolicy.frictionDomain,
            causalNoteActive,
          }
        : {}),
    },
    'Life outcome recorded'
  );
  return { status: 'recorded', entry: validated.entry, bqEmitted };
}
