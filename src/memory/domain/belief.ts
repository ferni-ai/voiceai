/**
 * Bayesian belief posterior math and AGM conflict classification for OntologyClaim.
 *
 * Pure domain module: zero Firestore or I/O imports. Tracks calibrated (mean, variance)
 * uncertainty so repeated corroboration narrows variance while conflicts between high-
 * confidence direct claims and lower-confidence or incompatible assertions enter the
 * 'contested' epistemic state instead of silently overwriting truth.
 *
 * @module memory/domain/belief
 */
import type { ProvenanceKind, ProvenanceSpeaker } from './provenance.js';

const CALIBRATION_BUCKETS = [
  'direct_confirmed',
  'direct_single',
  'corroborated_inferred',
  'single_inferred',
  'contested',
] as const;
type CalibrationBucket = (typeof CALIBRATION_BUCKETS)[number];

export interface BeliefPosterior {
  /** Point estimate of truth probability in [0, 1]. */
  readonly mean: number;
  /** Epistemic variance in [0, 0.25] (Beta(1,1) max = 0.25). */
  readonly variance: number;
  /** Independent observations folded into this posterior (>= 1). */
  readonly observationCount: number;
  /** Calibration bucket derived from source reliability & corroboration. */
  readonly calibrationBucket: CalibrationBucket;
}

interface ConflictClaimView {
  readonly attribute: string;
  readonly validFrom: string | null;
  readonly belief: BeliefPosterior;
  readonly speaker: ProvenanceSpeaker;
  readonly kind: ProvenanceKind;
  readonly editedByUser?: boolean;
}

const MAX_VARIANCE = 0.25;
const MIN_VARIANCE = 0.002;
const HIGH_CONF_MEAN = 0.8;
const HIGH_CONF_MAX_VAR = 0.04;
const IMMUTABLE_ATTRIBUTES = new Set(['birthday']);
const BELIEF_KEYS = ['mean', 'variance', 'observationCount', 'calibrationBucket'] as const;

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));
const round4 = (value: number): number => Math.round(value * 10_000) / 10_000;

/** Strict parser for stored BeliefPosterior objects. */
export function isValidBeliefPosterior(data: unknown): data is BeliefPosterior {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return false;
  const o = data as Record<string, unknown>;
  return (
    Object.keys(o).length === BELIEF_KEYS.length &&
    Object.keys(o).every((k) => (BELIEF_KEYS as readonly string[]).includes(k)) &&
    typeof o.mean === 'number' &&
    Number.isFinite(o.mean) &&
    o.mean >= 0 &&
    o.mean <= 1 &&
    typeof o.variance === 'number' &&
    Number.isFinite(o.variance) &&
    o.variance >= 0 &&
    o.variance <= MAX_VARIANCE &&
    typeof o.observationCount === 'number' &&
    Number.isInteger(o.observationCount) &&
    o.observationCount >= 1 &&
    (CALIBRATION_BUCKETS as readonly unknown[]).includes(o.calibrationBucket)
  );
}

/** Initial calibrated posterior for a newly created v2 claim. */
export function initialBelief(opts: {
  readonly kind: ProvenanceKind;
  readonly speaker: ProvenanceSpeaker;
  readonly confidence?: number;
  readonly confirmed?: boolean;
}): BeliefPosterior {
  const conf = opts.confidence;
  if (opts.speaker === 'callee') {
    return {
      mean: round4(clamp(conf ?? 0.45, 0, 1)),
      variance: 0.14,
      observationCount: 1,
      calibrationBucket: 'single_inferred',
    };
  }
  if (opts.confirmed) {
    return {
      mean: round4(clamp(conf ?? 0.95, 0.5, 1)),
      variance: 0.015,
      observationCount: 1,
      calibrationBucket: 'direct_confirmed',
    };
  }
  if (opts.kind === 'evidence' && opts.speaker === 'external_source') {
    return {
      mean: round4(clamp(conf ?? 0.9, 0, 1)),
      variance: 0.025,
      observationCount: 1,
      calibrationBucket: 'direct_single',
    };
  }
  if (opts.kind === 'evidence' && opts.speaker === 'caller') {
    return {
      mean: round4(clamp(conf ?? 0.88, 0, 1)),
      variance: 0.03,
      observationCount: 1,
      calibrationBucket: 'direct_single',
    };
  }
  return {
    mean: round4(clamp(conf ?? 0.65, 0, 1)),
    variance: 0.08,
    observationCount: 1,
    calibrationBucket: 'single_inferred',
  };
}

/**
 * Bayesian precision update on AGM DUP (idempotent corroboration): increments observation
 * count, shrinks variance, and upgrades calibration bucket once corroborated.
 */
export function corroborateBelief(
  prior: BeliefPosterior,
  observationConfidence: number,
  isDirectEvidence: boolean
): BeliefPosterior {
  const obs = clamp(observationConfidence, 0, 1);
  const priorVar = Math.max(prior.variance, MIN_VARIANCE);
  const obsVar = isDirectEvidence ? 0.03 : 0.08;
  const precisionSum = 1 / priorVar + 1 / obsVar;
  const nextVar = round4(clamp(1 / precisionSum, MIN_VARIANCE, MAX_VARIANCE));
  const nextMean = round4(clamp((prior.mean / priorVar + obs / obsVar) * (1 / precisionSum), 0, 1));
  const observationCount = prior.observationCount + 1;
  const isDirect =
    isDirectEvidence ||
    prior.calibrationBucket === 'direct_confirmed' ||
    prior.calibrationBucket === 'direct_single';
  const calibrationBucket: CalibrationBucket =
    isDirect && observationCount >= 2
      ? 'direct_confirmed'
      : isDirect
        ? 'direct_single'
        : 'corroborated_inferred';
  return { mean: nextMean, variance: nextVar, observationCount, calibrationBucket };
}

/** Grows variance and marks bucket 'contested' when conflicting evidence is preserved. */
export function contestBelief(prior: BeliefPosterior, challengerMean: number): BeliefPosterior {
  const spread = Math.abs(prior.mean - clamp(challengerMean, 0, 1));
  const boosted = Math.max(prior.variance * 1.8, prior.variance + 0.06, 0.08 + spread * 0.15);
  return {
    mean: prior.mean,
    variance: round4(clamp(boosted, 0.05, MAX_VARIANCE)),
    observationCount: prior.observationCount,
    calibrationBucket: 'contested',
  };
}

function isHighConfidenceDirect(view: ConflictClaimView): boolean {
  return (
    view.belief.mean >= HIGH_CONF_MEAN &&
    view.belief.variance <= HIGH_CONF_MAX_VAR &&
    view.kind === 'evidence' &&
    (view.speaker === 'caller' || view.speaker === 'external_source')
  );
}

/**
 * Returns true when an incoming conflicting value should enter 'contested' rather than
 * overwriting an existing high-confidence direct claim via AGM REV:
 * - lower-confidence or inferred incoming claim vs high-confidence direct existing claim;
 * - high-confidence direct conflict on the exact same validFrom instant or an immutable
 *   attribute (e.g. birthday), unless explicitly corrected by the user in-app.
 */
export function shouldContestConflict(
  existing: ConflictClaimView,
  incoming: ConflictClaimView
): boolean {
  if (!isHighConfidenceDirect(existing)) return false;
  if (incoming.editedByUser) return false;
  if (incoming.kind === 'claim' || incoming.belief.mean < HIGH_CONF_MEAN) return true;
  if (IMMUTABLE_ATTRIBUTES.has(existing.attribute)) return true;
  if (
    existing.validFrom !== null &&
    incoming.validFrom !== null &&
    Date.parse(existing.validFrom) === Date.parse(incoming.validFrom)
  ) {
    return true;
  }
  return false;
}

/** Deterministic v1 -> v2 BeliefPosterior upcast for legacy stored facts. */
export function upcastV1Belief(
  confidence: number,
  provenance: 'user_said' | 'inferred'
): BeliefPosterior {
  const isDirect = provenance === 'user_said';
  return {
    mean: round4(clamp(confidence, 0, 1)),
    variance: isDirect ? 0.04 : 0.09,
    observationCount: 1,
    calibrationBucket: isDirect ? 'direct_single' : 'single_inferred',
  };
}
