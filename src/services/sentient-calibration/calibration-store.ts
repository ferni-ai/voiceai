/**
 * Fail-closed safety checks, canonical store reads, and compact zero-PII snapshot
 * storage for nightly multi-horizon sentient calibration.
 *
 * @module services/sentient-calibration/calibration-store
 */

import type { DocumentData, Firestore } from '@google-cloud/firestore';
import {
  firestoreOntologyPredictionStore,
  type OntologyPrediction,
} from '../../memory/ontology/index.js';
import { isErasedOrErasing } from '../../utils/erasing-mark.js';
import {
  backgroundHeld,
  type BackgroundHoldReader,
} from '../../utils/minor-care-background-hold.js';
import { safeSet } from '../../utils/safe-firestore.js';
import {
  LIFE_OUTCOMES_COLLECTION,
  LIFE_OUTCOMES_SUBCOLLECTION,
  OUTCOME_DOMAINS,
  OUTCOME_HORIZONS,
  OUTCOME_SOURCES,
  type StoredOutcomeEntry,
} from '../outcomes/life-outcome-ledger.js';
import { holdsContentBack, readRecentCrisis } from '../safety/index.js';
import {
  CALIBRATION_HORIZONS,
  type MultiHorizonCalibrationSummary,
} from './calibration-metrics.js';

const CALIBRATION_SUBCOLLECTION = 'sentient_calibration';
const CALIBRATION_LATEST_DOC = 'latest';
const MAX_CALIBRATION_HISTORY = 30;

export type CalibrationBlockReason =
  | 'flag_off'
  | 'db_unavailable'
  | 'invalid_user_id'
  | 'safety_hold'
  | 'minor_hold'
  | 'crisis_quiet_window'
  | 'erased';

export interface CalibrationSnapshotDoc extends MultiHorizonCalibrationSummary {
  readonly schemaVersion: 1;
  readonly dayKey: string;
}

const UID_RE = /^[\w:.@+-]{1,200}$/;
const EMAIL_RE = /\S+@\S+\.\S+/;
const PHONE_RE = /(?:^|\D)(?:\+?1[-.\s]?)?(?:\(\d{3}\)|\d{3})?[-.\s]?\d{3}[-.\s]\d{4}(?:\D|$)/;
const DOMAIN_SET: ReadonlySet<string> = new Set(OUTCOME_DOMAINS);
const SOURCE_SET: ReadonlySet<string> = new Set(OUTCOME_SOURCES);
const HORIZON_SET: ReadonlySet<number> = new Set(OUTCOME_HORIZONS);

function isValidCalibrationUserId(userId: unknown): userId is string {
  if (typeof userId !== 'string') return false;
  const trimmed = userId.trim();
  if (!trimmed || trimmed !== userId || trimmed === '.' || trimmed.includes('..')) return false;
  if (!UID_RE.test(trimmed) || EMAIL_RE.test(trimmed) || PHONE_RE.test(trimmed)) return false;
  return true;
}

/** Fail-closed eligibility gate: blocks on missing db, invalid uid, holds, recent crisis, or erasure. */
export async function checkCalibrationEligibility(
  db: Firestore | null | undefined,
  userId: unknown,
  opts: { readonly safetyHold?: boolean; readonly held?: BackgroundHoldReader; readonly now?: Date }
): Promise<
  | { readonly ok: true; readonly db: Firestore; readonly userId: string }
  | { readonly ok: false; readonly reason: CalibrationBlockReason }
> {
  if (!db) return { ok: false, reason: 'db_unavailable' };
  if (!isValidCalibrationUserId(userId)) return { ok: false, reason: 'invalid_user_id' };
  if (opts.safetyHold === true) return { ok: false, reason: 'safety_hold' };
  const hold = await nightlyHoldReason(db, userId, opts);
  return hold === null ? { ok: true, db, userId } : { ok: false, reason: hold };
}

/** Holds every nightly per-user job checks before any read or write: minor, crisis, erasure. */
export async function nightlyHoldReason(
  db: Firestore,
  userId: string,
  opts: { readonly held?: BackgroundHoldReader; readonly now?: Date } = {}
): Promise<'minor_hold' | 'crisis_quiet_window' | 'erased' | null> {
  if (await backgroundHeld(userId, opts.held)) return 'minor_hold';
  const now = opts.now ?? new Date();
  if (holdsContentBack(await readRecentCrisis(db, userId, { mode: 'holdsContent', now }))) {
    return 'crisis_quiet_window';
  }
  try {
    const snap = await db.collection(LIFE_OUTCOMES_COLLECTION).doc(userId).get();
    if (isErasedOrErasing(snap)) return 'erased';
  } catch {
    return 'erased';
  }
  return null;
}

function hasValidOutcomeShape(d: Record<string, unknown>): boolean {
  const enumsOk =
    typeof d.domain === 'string' &&
    DOMAIN_SET.has(d.domain) &&
    typeof d.source === 'string' &&
    SOURCE_SET.has(d.source) &&
    typeof d.horizonDays === 'number' &&
    HORIZON_SET.has(d.horizonDays);
  const numsOk = [d.baselineValue, d.currentValue, d.delta, d.sampleDays].every(
    (v) => typeof v === 'number' && Number.isFinite(v)
  );
  return enumsOk && numsOk && typeof d.recordedAt === 'string';
}

function parseStoredOutcome(id: string, raw: unknown): StoredOutcomeEntry | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const d = raw as Record<string, unknown>;
  if (!hasValidOutcomeShape(d)) return null;
  return {
    entryId: typeof d.entryId === 'string' ? d.entryId : id,
    domain: d.domain as StoredOutcomeEntry['domain'],
    horizonDays: d.horizonDays as StoredOutcomeEntry['horizonDays'],
    source: d.source as StoredOutcomeEntry['source'],
    baselineValue: d.baselineValue as number,
    currentValue: d.currentValue as number,
    delta: d.delta as number,
    sampleDays: d.sampleDays as number,
    recordedAt: d.recordedAt as string,
    ...(typeof d.wellbeingScore === 'number' ? { wellbeingScore: d.wellbeingScore } : {}),
    ...(typeof d.socialVitalityScore === 'number'
      ? { socialVitalityScore: d.socialVitalityScore }
      : {}),
    schemaVersion: 1,
  };
}

/** Loads canonical OntologyPrediction + LifeOutcomeLedger inputs for one eligible user. */
export async function loadCalibrationInputs(
  db: Firestore,
  userId: string
): Promise<{
  readonly predictions: readonly OntologyPrediction[];
  readonly outcomes: readonly StoredOutcomeEntry[];
}> {
  const predStore = firestoreOntologyPredictionStore(db);
  const [predictions, outcomeSnap] = await Promise.all([
    predStore.listByUser(userId, { limit: 200 }),
    db
      .collection(LIFE_OUTCOMES_COLLECTION)
      .doc(userId)
      .collection(LIFE_OUTCOMES_SUBCOLLECTION)
      .limit(100)
      .get(),
  ]);
  const outcomes: StoredOutcomeEntry[] = [];
  for (const doc of outcomeSnap.docs) {
    const parsed = parseStoredOutcome(doc.id, doc.data());
    if (parsed) outcomes.push(parsed);
  }
  return { predictions, outcomes };
}

/** Persists compact zero-PII calibration snapshot (`latest` + bounded `nightly_YYYY-MM-DD`). */
export async function persistCalibrationSnapshot(
  db: Firestore,
  userId: string,
  summary: MultiHorizonCalibrationSummary,
  now: Date = new Date()
): Promise<CalibrationSnapshotDoc> {
  const dayKey = now.toISOString().slice(0, 10);
  const horizons = Object.fromEntries(
    CALIBRATION_HORIZONS.map((h) => [h, summary.horizons[h]])
  ) as MultiHorizonCalibrationSummary['horizons'];
  const doc: CalibrationSnapshotDoc = {
    schemaVersion: 1,
    dayKey,
    evaluatedAt: summary.evaluatedAt,
    attributedDueCount: summary.attributedDueCount,
    unresolvedDueCount: summary.unresolvedDueCount,
    horizons,
    overall: summary.overall,
    agencyGuardrail: summary.agencyGuardrail,
    styleArmWeights: summary.styleArmWeights,
  };
  const col = db
    .collection(LIFE_OUTCOMES_COLLECTION)
    .doc(userId)
    .collection(CALIBRATION_SUBCOLLECTION);
  const payload: DocumentData = { ...doc };
  await safeSet(col.doc(CALIBRATION_LATEST_DOC), payload);
  await safeSet(col.doc(`nightly_${dayKey}`), payload);

  // Bounded history window: prune oldest nightly snapshots beyond MAX_CALIBRATION_HISTORY.
  try {
    const existing = await col.limit(MAX_CALIBRATION_HISTORY + 20).get();
    const nightlyIds = existing.docs
      .map((d) => d.id)
      .filter((id) => id.startsWith('nightly_'))
      .sort();
    const overflow = nightlyIds.length - MAX_CALIBRATION_HISTORY;
    if (overflow > 0) {
      await Promise.all(
        nightlyIds.slice(0, overflow).map(async (id) => {
          const ref = col.doc(id);
          if (typeof ref.delete === 'function') await ref.delete();
        })
      );
    }
  } catch {
    // Non-fatal: history pruning is best-effort and never blocks calibration persistence.
  }
  return doc;
}
