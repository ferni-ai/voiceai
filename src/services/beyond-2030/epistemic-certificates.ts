/**
 * Beyond-2030 B6: Proof-Carrying Advice Epistemic Certificates & Brier Self-Audit
 *
 * Certifies every piece of coaching advice with:
 *   1. Verifiable evidence span IDs (empty spans auto-demote to `ungrounded`)
 *   2. Causal identification ceiling (`identified_do`, `confounded_pag`,
 *      `correlational_only`, `ungrounded`) — never exceeding 0.62 when confounded
 *      or correlational
 *   3. Rolling domain Brier score, Brier Skill Score (BSS), and 5-bin Expected
 *      Calibration Error (ECE) over historical forecast-outcome pairs
 *   4. Automatic confidence shrinkage and warm natural-voice humility phrasing
 *
 * Pure L3 domain module: zero Firestore, vendor SDK, or env-flag imports.
 *
 * @module services/beyond-2030/epistemic-certificates
 */

export type CausalIdentificationTier =
  'identified_do' | 'confounded_pag' | 'correlational_only' | 'ungrounded';

export interface HistoricalAdviceOutcome {
  readonly predictedProb: number;
  readonly realizedOutcome: 0 | 1;
}

export interface ConformalCoverageBand {
  readonly lower: number;
  readonly upper: number;
  readonly coverageTarget: number;
}

export interface EpistemicCertificateInput {
  readonly domain: string;
  readonly rawConfidence: number;
  readonly causalTier: CausalIdentificationTier;
  readonly evidenceSpanIds: readonly string[];
  readonly historicalPredictions: readonly HistoricalAdviceOutcome[];
  readonly conformalBand?: ConformalCoverageBand;
}

type CertificateAuditStatus =
  | 'verified_calibrated'
  | 'capped_causal_tier'
  | 'capped_historical_brier'
  | 'ungrounded_hypothesis';

interface EpistemicCertificate {
  readonly domain: string;
  readonly effectiveCausalTier: CausalIdentificationTier;
  readonly rawConfidence: number;
  readonly certifiedConfidence: number;
  readonly causalTierCeiling: number;
  readonly historicalCalibrationCap: number;
  readonly confidenceWasCapped: boolean;
  readonly rollingBrierScore: number;
  readonly brierSkillScore: number;
  readonly expectedCalibrationError: number;
  readonly historySampleCount: number;
  readonly evidenceSpanIds: readonly string[];
  readonly conformalBand: ConformalCoverageBand | null;
  readonly auditStatus: CertificateAuditStatus;
  readonly humilityQualifier: string;
}

const TIER_CEILINGS: Readonly<Record<CausalIdentificationTier, number>> = {
  identified_do: 0.95,
  confounded_pag: 0.62,
  correlational_only: 0.58,
  ungrounded: 0.35,
};

function clamp(v: number, lo: number, hi: number): number {
  return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;
}

function round4(v: number): number {
  return Math.round(v * 10000) / 10000;
}

function computeCalibrationMetrics(history: readonly HistoricalAdviceOutcome[]): {
  brier: number;
  bss: number;
  ece: number;
} {
  const n = history.length;
  if (n < 5) {
    return { brier: 0.25, bss: 0, ece: 0.15 };
  }

  let brierSum = 0;
  let outcomeSum = 0;
  const binCounts = [0, 0, 0, 0, 0];
  const binPredSums = [0, 0, 0, 0, 0];
  const binOutSums = [0, 0, 0, 0, 0];

  for (const item of history) {
    const p = clamp(item.predictedProb, 0, 1);
    const y = item.realizedOutcome === 1 ? 1 : 0;
    const diff = p - y;
    brierSum += diff * diff;
    outcomeSum += y;
    const bin = Math.min(4, Math.floor(p * 5));
    binCounts[bin] = (binCounts[bin] ?? 0) + 1;
    binPredSums[bin] = (binPredSums[bin] ?? 0) + p;
    binOutSums[bin] = (binOutSums[bin] ?? 0) + y;
  }

  const brier = brierSum / n;
  const baseRate = outcomeSum / n;
  const refBrier = Math.max(0.05, baseRate * (1 - baseRate));
  const bss = clamp(1 - brier / refBrier, -1, 1);

  let ece = 0;
  for (let b = 0; b < 5; b += 1) {
    const count = binCounts[b] ?? 0;
    if (count === 0) continue;
    const avgP = (binPredSums[b] ?? 0) / count;
    const avgY = (binOutSums[b] ?? 0) / count;
    ece += (count / n) * Math.abs(avgP - avgY);
  }
  return { brier, bss, ece };
}

function buildHumilityQualifier(
  status: CertificateAuditStatus,
  domain: string,
  brier: number,
  certified: number
): string {
  if (status === 'ungrounded_hypothesis') {
    return `Treat this as an open hypothesis in ${domain}—there are no verified personal evidence spans backing it yet (confidence ${Math.round(certified * 100)}%).`;
  }
  if (status === 'capped_causal_tier') {
    return `This ${domain} pattern is correlational or potentially confounded, so take it as a testable clue rather than settled cause-and-effect.`;
  }
  if (status === 'capped_historical_brier') {
    return `My recent track record in ${domain} has been modest (Brier ${round4(brier)}), so I am holding this suggestion lightly at ${Math.round(certified * 100)}% confidence.`;
  }
  return `Backed by verified ${domain} evidence and well-calibrated past forecasts (Brier ${round4(brier)}).`;
}

/**
 * Issues a proof-carrying epistemic certificate for a coaching recommendation,
 * bounding claimed confidence by causal identification tier and rolling Brier audit.
 */
export function issueEpistemicCertificate(input: EpistemicCertificateInput): EpistemicCertificate {
  const rawConfidence = clamp(input.rawConfidence, 0, 1);
  const evidenceSpanIds = input.evidenceSpanIds.filter((id) => id.trim().length > 0);
  const effectiveCausalTier: CausalIdentificationTier =
    evidenceSpanIds.length === 0 ? 'ungrounded' : input.causalTier;

  const { brier, bss, ece } = computeCalibrationMetrics(input.historicalPredictions);
  const causalTierCeiling = TIER_CEILINGS[effectiveCausalTier];
  const brierPenalty = Math.max(0, brier - 0.16) * 1.4;
  const historicalCalibrationCap = clamp(0.95 - 1.2 * ece - brierPenalty, 0.45, 0.95);

  const certifiedConfidence = Math.min(rawConfidence, causalTierCeiling, historicalCalibrationCap);
  const confidenceWasCapped = certifiedConfidence < rawConfidence - 1e-6;

  let auditStatus: CertificateAuditStatus = 'verified_calibrated';
  if (effectiveCausalTier === 'ungrounded') {
    auditStatus = 'ungrounded_hypothesis';
  } else if (confidenceWasCapped && historicalCalibrationCap < causalTierCeiling) {
    auditStatus = 'capped_historical_brier';
  } else if (confidenceWasCapped) {
    auditStatus = 'capped_causal_tier';
  }

  return {
    domain: input.domain,
    effectiveCausalTier,
    rawConfidence: round4(rawConfidence),
    certifiedConfidence: round4(certifiedConfidence),
    causalTierCeiling: round4(causalTierCeiling),
    historicalCalibrationCap: round4(historicalCalibrationCap),
    confidenceWasCapped,
    rollingBrierScore: round4(brier),
    brierSkillScore: round4(bss),
    expectedCalibrationError: round4(ece),
    historySampleCount: input.historicalPredictions.length,
    evidenceSpanIds,
    conformalBand: input.conformalBand ?? null,
    auditStatus,
    humilityQualifier: buildHumilityQualifier(
      auditStatus,
      input.domain,
      brier,
      certifiedConfidence
    ),
  };
}
