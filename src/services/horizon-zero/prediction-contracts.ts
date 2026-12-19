/**
 * Horizon-Zero H2: Closed-Loop Self-Auditing Prediction Contracts
 *
 * Audits coaching advice contracts against realized follow-through outcomes:
 *   - Partitions contracts into verified, due-for-verification, and pending
 *   - Computes per-domain & overall strictly proper Brier score, signed
 *     overconfidence bias mean(p - y), and signed expected-vs-realized delta error
 *   - Flags high-confidence misses (predictedProb >= 0.70 and realizedOutcome === 0)
 *     for proactive humility ownership (closed template, zero raw user prose)
 *   - Computes updated per-domain confidence ceilings from realized calibration
 *
 * Pure L3 domain module: zero Firestore, vendor SDK, or env-flag imports.
 * @module services/horizon-zero/prediction-contracts
 */

export interface AdvicePredictionContract {
  readonly id: string;
  readonly domain: string;
  readonly predictedProb: number;
  readonly expectedDelta: number;
  readonly verifyAtIso: string;
  readonly realizedOutcome?: 0 | 1;
  readonly realizedDelta?: number;
}

export interface PredictionContractAuditInput {
  readonly contracts: readonly AdvicePredictionContract[];
  readonly nowIso: string;
}

interface DomainCalibrationSummary {
  readonly domain: string;
  readonly verifiedCount: number;
  readonly brierScore: number;
  readonly overconfidenceBias: number;
  readonly meanDeltaError: number;
  readonly recommendedConfidenceCap: number;
}

interface OwnedPredictionMiss {
  readonly contractId: string;
  readonly domain: string;
  readonly predictedProb: number;
  readonly ownershipStatement: string;
}

interface PredictionContractAuditReport {
  readonly verifiedCount: number;
  readonly dueForVerificationIds: readonly string[];
  readonly pendingIds: readonly string[];
  readonly overallBrierScore: number;
  readonly overallOverconfidenceBias: number;
  readonly recommendedGlobalConfidenceCap: number;
  readonly domainSummaries: readonly DomainCalibrationSummary[];
  readonly ownedMisses: readonly OwnedPredictionMiss[];
}

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;
const round4 = (v: number): number => Math.round(v * 10000) / 10000;

function computeConfidenceCap(
  brier: number,
  overconfidenceBias: number,
  verifiedCount: number
): number {
  if (verifiedCount < 3) return 0.72;
  const biasPenalty = Math.max(0, overconfidenceBias) * 0.55;
  const brierPenalty = Math.max(0, brier - 0.12) * 1.4;
  return round4(clamp(0.95 - brierPenalty - biasPenalty, 0.45, 0.95));
}

/**
 * Evaluates closed-loop advice prediction contracts against realized outcomes
 * and recalibrates per-domain confidence ceilings.
 */
export function auditPredictionContracts(
  input: PredictionContractAuditInput
): PredictionContractAuditReport {
  const nowMs = Date.parse(input.nowIso);
  const dueForVerificationIds: string[] = [];
  const pendingIds: string[] = [];
  const ownedMisses: OwnedPredictionMiss[] = [];

  const byDomain = new Map<
    string,
    { brierSum: number; biasSum: number; deltaErrSum: number; deltaCount: number; count: number }
  >();

  let totalVerified = 0;
  let totalBrier = 0;
  let totalBias = 0;

  for (const c of input.contracts) {
    const p = clamp(c.predictedProb, 0, 1);
    if (c.realizedOutcome === undefined) {
      const verifyMs = Date.parse(c.verifyAtIso);
      if (Number.isFinite(verifyMs) && Number.isFinite(nowMs) && verifyMs <= nowMs) {
        dueForVerificationIds.push(c.id);
      } else {
        pendingIds.push(c.id);
      }
      continue;
    }

    const y = c.realizedOutcome === 1 ? 1 : 0;
    const brier = (p - y) * (p - y);
    const bias = p - y;
    totalVerified += 1;
    totalBrier += brier;
    totalBias += bias;

    const acc = byDomain.get(c.domain) ?? {
      brierSum: 0,
      biasSum: 0,
      deltaErrSum: 0,
      deltaCount: 0,
      count: 0,
    };
    acc.brierSum += brier;
    acc.biasSum += bias;
    acc.count += 1;
    if (c.realizedDelta !== undefined && Number.isFinite(c.realizedDelta)) {
      acc.deltaErrSum += c.expectedDelta - c.realizedDelta;
      acc.deltaCount += 1;
    }
    byDomain.set(c.domain, acc);

    if (p >= 0.7 && y === 0) {
      ownedMisses.push({
        contractId: c.id,
        domain: c.domain,
        predictedProb: round4(p),
        ownershipStatement: `High-confidence ${c.domain} forecast (${Math.round(p * 100)}%) missed; recalibrating ${c.domain} confidence ceiling downward.`,
      });
    }
  }

  const domainSummaries: DomainCalibrationSummary[] = [...byDomain.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([domain, acc]) => {
      const brierScore = acc.brierSum / acc.count;
      const overconfidenceBias = acc.biasSum / acc.count;
      const meanDeltaError = acc.deltaCount > 0 ? acc.deltaErrSum / acc.deltaCount : 0;
      return {
        domain,
        verifiedCount: acc.count,
        brierScore: round4(brierScore),
        overconfidenceBias: round4(overconfidenceBias),
        meanDeltaError: round4(meanDeltaError),
        recommendedConfidenceCap: computeConfidenceCap(brierScore, overconfidenceBias, acc.count),
      };
    });

  const overallBrier = totalVerified > 0 ? totalBrier / totalVerified : 0.25;
  const overallBias = totalVerified > 0 ? totalBias / totalVerified : 0;

  return {
    verifiedCount: totalVerified,
    dueForVerificationIds,
    pendingIds,
    overallBrierScore: round4(overallBrier),
    overallOverconfidenceBias: round4(overallBias),
    recommendedGlobalConfidenceCap: computeConfidenceCap(overallBrier, overallBias, totalVerified),
    domainSummaries,
    ownedMisses,
  };
}
