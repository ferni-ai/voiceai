/**
 * Pure multi-horizon (24h / 72h / 7d) advice outcome attribution and calibration math:
 * rolling Brier Score, Brier Skill Score (BSS), 5-bin ECE, overconfidence clamping,
 * and HumanAgencyIndex autonomy guardrail integration.
 *
 * Pure domain module: zero Firestore, vendor SDK, or env-flag imports.
 *
 * @module services/sentient-calibration/calibration-metrics
 */

import {
  computeBrierError,
  isTerminalPredictionStatus,
  type OntologyDomain,
  type OntologyPrediction,
  type TerminalPredictionStatus,
} from '../../memory/ontology/index.js';
import type { CoachingArm } from '../cognitive/index.js';
import type { HumanAgencySignals } from '../mccl-agency/index.js';
import type { OutcomeDomain, StoredOutcomeEntry } from '../outcomes/life-outcome-ledger.js';
import { computeAgencyGuardrail, type AgencyGuardrailSummary } from './agency-guardrail.js';

export const CALIBRATION_HORIZONS = ['24h', '72h', '7d'] as const;
type CalibrationHorizon = (typeof CALIBRATION_HORIZONS)[number];

interface HorizonMetrics {
  readonly sampleCount: number;
  readonly brierScore: number | null;
  readonly brierSkillScore: number | null;
  readonly ece: number | null;
  readonly overconfidenceRate: number;
  readonly meanSignedError: number;
  readonly confidenceScale: number;
  readonly recommendedConfidenceCap: number;
  readonly overconfidenceClamped: boolean;
}

export interface MultiHorizonCalibrationSummary {
  readonly evaluatedAt: string;
  readonly attributedDueCount: number;
  readonly unresolvedDueCount: number;
  readonly horizons: Readonly<Record<CalibrationHorizon, HorizonMetrics>>;
  readonly overall: HorizonMetrics;
  readonly agencyGuardrail: AgencyGuardrailSummary;
  readonly styleArmWeights: Readonly<Record<CoachingArm, number>>;
}

interface ScoredSample {
  readonly confidence: number;
  readonly realized: number;
}

const HOUR_MS = 3_600_000;
const ECE_BINS = 5;
const OVERCONFIDENCE_MARGIN = 0.15;

const DOMAIN_TO_OUTCOMES: Readonly<Record<OntologyDomain, readonly OutcomeDomain[]>> = {
  health: ['sleep_hrv', 'wellbeing_checkin'],
  money: ['financial_stability'],
  work: ['focus_commitments', 'habit_durability'],
  practice: ['habit_durability', 'focus_commitments'],
  dates: ['focus_commitments', 'wellbeing_checkin'],
  people: ['wellbeing_checkin'],
  general: ['wellbeing_checkin', 'habit_durability', 'focus_commitments'],
};

const clamp = (v: number, min: number, max: number): number =>
  Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : min;
const round6 = (v: number): number => Math.round(v * 1_000_000) / 1_000_000;
const round4 = (v: number): number => Math.round(v * 10_000) / 10_000;

function bucketHorizon(elapsedHours: number): CalibrationHorizon | null {
  if (!Number.isFinite(elapsedHours)) return null;
  const h = Math.max(0, elapsedHours);
  if (h <= 24) return '24h';
  if (h <= 72) return '72h';
  return h <= 168 ? '7d' : null;
}

function terminalScore(status: TerminalPredictionStatus): number | null {
  if (status === 'confirmed' || status === 'prevented_by_intervention') return 1;
  if (status === 'partially_confirmed') return 0.5;
  return status === 'falsified' ? 0 : null;
}

function ledgerScore(entry: StoredOutcomeEntry): number {
  if (entry.wellbeingScore !== undefined && Number.isFinite(entry.wellbeingScore)) {
    return clamp((entry.wellbeingScore - 1) / 4, 0, 1);
  }
  return entry.delta > 0 ? 1 : entry.delta < 0 ? 0 : 0.5;
}

function matchLedger(
  pred: OntologyPrediction,
  outcomes: readonly StoredOutcomeEntry[],
  nowMs: number
): { entry: StoredOutcomeEntry; elapsedHours: number } | null {
  const createdMs = Date.parse(pred.createdAt);
  if (!Number.isFinite(createdMs)) return null;
  const allowed = DOMAIN_TO_OUTCOMES[pred.domain];
  let best: { entry: StoredOutcomeEntry; elapsedHours: number } | null = null;
  for (const entry of outcomes) {
    if (!allowed.includes(entry.domain)) continue;
    const recMs = Date.parse(entry.recordedAt);
    if (!Number.isFinite(recMs) || recMs < createdMs || recMs > nowMs) continue;
    const elapsedHours = (recMs - createdMs) / HOUR_MS;
    if (elapsedHours <= 168 && (!best || elapsedHours < best.elapsedHours)) {
      best = { entry, elapsedHours };
    }
  }
  return best;
}

function computeBucketMetrics(samples: readonly ScoredSample[]): HorizonMetrics {
  const n = samples.length;
  if (n === 0) {
    return {
      sampleCount: 0,
      brierScore: null,
      brierSkillScore: null,
      ece: null,
      overconfidenceRate: 0,
      meanSignedError: 0,
      confidenceScale: 1,
      recommendedConfidenceCap: 0.95,
      overconfidenceClamped: false,
    };
  }
  let brierSum = 0;
  let ySum = 0;
  let signedErrSum = 0;
  let overconfCount = 0;
  const bins = Array.from({ length: ECE_BINS }, () => ({ count: 0, pSum: 0, ySum: 0 }));

  for (const s of samples) {
    const p = clamp(s.confidence, 0, 1);
    const y = clamp(s.realized, 0, 1);
    brierSum += computeBrierError(p, y);
    ySum += y;
    const err = p - y;
    signedErrSum += err;
    if (err > OVERCONFIDENCE_MARGIN) overconfCount++;
    const bin = bins.at(Math.min(ECE_BINS - 1, Math.floor(p * ECE_BINS)));
    if (bin !== undefined) {
      bin.count++;
      bin.pSum += p;
      bin.ySum += y;
    }
  }

  const bs = brierSum / n;
  const yBar = ySum / n;
  const bsRef = samples.reduce((acc, s) => acc + (yBar - clamp(s.realized, 0, 1)) ** 2, 0) / n;
  const bss = bsRef > 1e-12 ? 1 - bs / bsRef : bs <= 1e-12 ? 1 : 0;
  const ece = bins.reduce(
    (acc, b) =>
      b.count ? acc + (b.count / n) * Math.abs(b.pSum / b.count - b.ySum / b.count) : acc,
    0
  );

  const overconfRate = overconfCount / n;
  const meanErr = signedErrSum / n;
  const clamped =
    n >= 3 && (overconfRate >= 0.5 || meanErr >= 0.2 || (ece >= 0.2 && meanErr > 0.1));
  return {
    sampleCount: n,
    brierScore: round6(bs),
    brierSkillScore: round6(bss),
    ece: round6(ece),
    overconfidenceRate: round4(overconfRate),
    meanSignedError: round4(meanErr),
    confidenceScale: round4(clamped ? clamp(1 - meanErr * 0.75, 0.6, 0.9) : 1),
    recommendedConfidenceCap: round4(clamped ? clamp(0.95 - meanErr * 0.6, 0.55, 0.85) : 0.95),
    overconfidenceClamped: clamped,
  };
}

/** Attributes due & resolved predictions across 24h/72h/7d and computes calibration + agency guardrails. */
export function evaluateMultiHorizonCalibration(input: {
  readonly predictions: readonly OntologyPrediction[];
  readonly outcomes: readonly StoredOutcomeEntry[];
  readonly now?: Date;
  readonly agencySignalsOverride?: HumanAgencySignals;
}): MultiHorizonCalibrationSummary {
  const now = input.now ?? new Date();
  const nowMs = now.getTime();
  const safePreds = input.predictions.filter(
    (p) =>
      p.forgottenAt === null && p.sensitivity !== 'crisis_locked' && p.sensitivity !== 'minor_held'
  );
  const buckets: Record<CalibrationHorizon, ScoredSample[]> = { '24h': [], '72h': [], '7d': [] };
  let attributedDueCount = 0;
  let unresolvedDueCount = 0;

  for (const pred of safePreds) {
    if (isTerminalPredictionStatus(pred.status) && pred.outcome) {
      const realized = pred.outcome.realizedScore ?? terminalScore(pred.outcome.outcome);
      if (realized === null) continue;
      const horizon = bucketHorizon(
        (Date.parse(pred.outcome.resolvedAt) - Date.parse(pred.createdAt)) / HOUR_MS
      );
      if (horizon) buckets[horizon].push({ confidence: pred.confidence, realized });
    } else if (
      !isTerminalPredictionStatus(pred.status) &&
      Date.parse(pred.targetWindow.endAt) <= nowMs
    ) {
      const matched = matchLedger(pred, input.outcomes, nowMs);
      const horizon = matched ? bucketHorizon(matched.elapsedHours) : null;
      if (!matched || !horizon) {
        unresolvedDueCount++;
        continue;
      }
      attributedDueCount++;
      buckets[horizon].push({ confidence: pred.confidence, realized: ledgerScore(matched.entry) });
    }
  }

  const allSamples = [...buckets['24h'], ...buckets['72h'], ...buckets['7d']];
  const overall = computeBucketMetrics(allSamples);
  const { agencyGuardrail, styleArmWeights } = computeAgencyGuardrail({
    predictions: safePreds,
    outcomes: input.outcomes,
    positiveSampleCount: allSamples.filter((s) => s.realized >= 0.5).length,
    totalSampleCount: allSamples.length,
    overconfidenceClamped: overall.overconfidenceClamped,
    agencySignalsOverride: input.agencySignalsOverride,
  });

  return {
    evaluatedAt: now.toISOString(),
    attributedDueCount,
    unresolvedDueCount,
    horizons: {
      '24h': computeBucketMetrics(buckets['24h']),
      '72h': computeBucketMetrics(buckets['72h']),
      '7d': computeBucketMetrics(buckets['7d']),
    },
    overall,
    agencyGuardrail,
    styleArmWeights,
  };
}
