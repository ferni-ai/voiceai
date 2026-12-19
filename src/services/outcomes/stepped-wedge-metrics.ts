/**
 * Verified life-outcome metric allowlist and engagement-only proxy rejection rules
 * for stepped-wedge causal attribution.
 *
 * @module services/outcomes/stepped-wedge-metrics
 */
export const ENGAGEMENT_ONLY_PROXY_METRICS = [
  'session_duration',
  'call_count',
  'retention_streak',
  'message_count',
  'daily_active_minutes',
  'turns_per_session',
  'app_opens',
  'streak_days',
] as const;

export const VERIFIED_OUTCOME_METRICS = [
  'sleep_duration_hours',
  'hrv_rmssd_ms',
  'savings_rate_pct',
  'overdraft_free_days',
  'focus_block_completion_rate',
  'commitment_closure_rate',
  'habit_durability_score',
  'wellbeing_composite',
  'social_vitality_score',
] as const;

export type VerifiedOutcomeMetric = (typeof VERIFIED_OUTCOME_METRICS)[number];
export type MetricDirection = 'higher_is_better' | 'lower_is_better';

export type AttributionErrorCode =
  | 'engagement_proxy_rejected'
  | 'unknown_metric'
  | 'invalid_horizon'
  | 'invalid_input'
  | 'insufficient_samples'
  | 'no_stepped_wedge_overlap';

export interface AttributionFailure {
  readonly ok: false;
  readonly code: AttributionErrorCode;
  readonly metric: string;
  readonly reason: string;
}

const PROXY_SET: ReadonlySet<string> = new Set(ENGAGEMENT_ONLY_PROXY_METRICS);
const VERIFIED_SET: ReadonlySet<string> = new Set(VERIFIED_OUTCOME_METRICS);

function normalizeMetricName(metric: string): string {
  return metric
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
}

export function attributionFail(
  code: AttributionErrorCode,
  metric: string,
  reason: string
): AttributionFailure {
  return { ok: false, code, metric, reason };
}

export interface SteppedWedgeClusterPeriod {
  readonly clusterId: string;
  readonly period: number;
  readonly exposed: boolean;
  readonly meanOutcome: number;
  readonly sampleSize: number;
}

export interface PeriodBucket {
  ctrlSum: number;
  ctrlN: number;
  expSum: number;
  expN: number;
}

function isValidClusterObservation(obs: SteppedWedgeClusterPeriod): boolean {
  return (
    obs.clusterId.trim().length > 0 &&
    Number.isInteger(obs.period) &&
    obs.period >= 0 &&
    Number.isFinite(obs.meanOutcome) &&
    Number.isInteger(obs.sampleSize) &&
    obs.sampleSize >= 1
  );
}

/** Validates and aggregates stepped-wedge cluster observations by period. */
export function groupSteppedWedgeByPeriod(
  observations: readonly SteppedWedgeClusterPeriod[]
): Map<number, PeriodBucket> | null {
  const byPeriod = new Map<number, PeriodBucket>();
  for (const obs of observations) {
    if (!isValidClusterObservation(obs)) return null;
    const bucket = byPeriod.get(obs.period) ?? { ctrlSum: 0, ctrlN: 0, expSum: 0, expN: 0 };
    if (obs.exposed) {
      bucket.expSum += obs.meanOutcome * obs.sampleSize;
      bucket.expN += obs.sampleSize;
    } else {
      bucket.ctrlSum += obs.meanOutcome * obs.sampleSize;
      bucket.ctrlN += obs.sampleSize;
    }
    byPeriod.set(obs.period, bucket);
  }
  return byPeriod;
}

/** Validates that a metric is a verified real-world outcome and not an engagement proxy. */
export function validateOutcomeMetric(
  metric: string
): { readonly ok: true; readonly metric: VerifiedOutcomeMetric } | AttributionFailure {
  const normalized = normalizeMetricName(metric);
  if (!normalized) {
    return attributionFail('invalid_input', metric, 'Metric name must be a non-empty string');
  }
  if (PROXY_SET.has(normalized)) {
    return attributionFail(
      'engagement_proxy_rejected',
      normalized,
      `Engagement-only proxy metric "${normalized}" is forbidden for life-outcome attribution`
    );
  }
  if (!VERIFIED_SET.has(normalized)) {
    return attributionFail(
      'unknown_metric',
      normalized,
      `Metric "${normalized}" is not registered in VERIFIED_OUTCOME_METRICS`
    );
  }
  const verified = VERIFIED_OUTCOME_METRICS.find((item) => item === normalized);
  if (!verified) {
    return attributionFail('unknown_metric', normalized, 'Metric lookup failed');
  }
  return { ok: true, metric: verified };
}
