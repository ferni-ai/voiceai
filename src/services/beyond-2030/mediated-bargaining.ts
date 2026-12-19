/**
 * Beyond-2030 B3: Privacy-Preserving Dual-Agent Mediated Bargaining
 *
 * Computes exact Zone of Possible Agreement (ZOPA) feasibility, Pareto-optimal
 * frontier, Nash Bargaining Solution (NBS), and Kalai-Smorodinsky Bargaining
 * Solution (KSBS) over bounded numeric preference vectors for two parties.
 *
 * Neither party's private issue weights nor reservation utility (BATNA) is
 * echoed in the returned mediation report, preserving bilateral privacy while
 * uncovering integrative win-win allocations.
 *
 * Pure L3 domain module: zero Firestore, vendor SDK, or env-flag imports.
 *
 * @module services/beyond-2030/mediated-bargaining
 */

export interface PartyPreferenceProfile {
  readonly reservationUtility: number;
  readonly issueWeights: Readonly<Record<string, number>>;
}

export interface MediationCandidate {
  readonly id: string;
  readonly partyAScores: Readonly<Record<string, number>>;
  readonly partyBScores: Readonly<Record<string, number>>;
}

export interface MediatedBargainingInput {
  readonly issues: readonly string[];
  readonly partyA: PartyPreferenceProfile;
  readonly partyB: PartyPreferenceProfile;
  readonly candidates: readonly MediationCandidate[];
}

export interface MediatedBargainingReport {
  readonly zopaExists: boolean;
  readonly zopaCount: number;
  readonly paretoCount: number;
  readonly nashProposalId: string | null;
  readonly kalaiSmorodinskyProposalId: string | null;
  readonly recommendedProposalId: string | null;
  readonly fairnessBalanceScore: number;
  readonly privacyGuarantee: 'zero_raw_preference_leakage';
  readonly mediationSummary: string;
}

interface ScoredCandidate {
  readonly id: string;
  readonly uA: number;
  readonly uB: number;
}

const EPS = 1e-9;

function clamp01(val: number): number {
  return Number.isFinite(val) ? Math.max(0, Math.min(1, val)) : 0;
}

function round4(val: number): number {
  return Math.round(val * 10000) / 10000;
}

function normalizeWeights(
  issues: readonly string[],
  raw: Readonly<Record<string, number>>
): number[] {
  const positive = issues.map((issue) => Math.max(0, clamp01(raw[issue] ?? 0)));
  const total = positive.reduce((acc, w) => acc + w, 0);
  if (total <= EPS) {
    const uniform = issues.length > 0 ? 1 / issues.length : 0;
    return issues.map(() => uniform);
  }
  return positive.map((w) => w / total);
}

function scoreUtility(
  issues: readonly string[],
  weights: readonly number[],
  scores: Readonly<Record<string, number>>
): number {
  let sum = 0;
  for (let i = 0; i < issues.length; i += 1) {
    const issue = issues[i];
    const w = weights[i] ?? 0;
    if (issue !== undefined) {
      sum += w * clamp01(scores[issue] ?? 0);
    }
  }
  return sum;
}

function extractParetoFrontier(zopa: readonly ScoredCandidate[]): ScoredCandidate[] {
  return zopa.filter((cand) => {
    for (const other of zopa) {
      if (other.id === cand.id) continue;
      const weaklyBetter = other.uA >= cand.uA - EPS && other.uB >= cand.uB - EPS;
      const strictlyBetter = other.uA > cand.uA + EPS || other.uB > cand.uB + EPS;
      if (weaklyBetter && strictlyBetter) return false;
    }
    return true;
  });
}

function selectNashSolution(
  pareto: readonly ScoredCandidate[],
  dA: number,
  dB: number
): ScoredCandidate | null {
  let best: ScoredCandidate | null = null;
  let bestProduct = -1;
  for (const cand of pareto) {
    const product = (cand.uA - dA) * (cand.uB - dB);
    if (product > bestProduct + EPS) {
      bestProduct = product;
      best = cand;
    }
  }
  return best;
}

function selectKalaiSmorodinsky(
  pareto: readonly ScoredCandidate[],
  dA: number,
  dB: number
): { candidate: ScoredCandidate | null; balance: number } {
  let maxA = dA;
  let maxB = dB;
  for (const cand of pareto) {
    if (cand.uA > maxA) maxA = cand.uA;
    if (cand.uB > maxB) maxB = cand.uB;
  }
  const spanA = Math.max(EPS, maxA - dA);
  const spanB = Math.max(EPS, maxB - dB);

  let best: ScoredCandidate | null = null;
  let bestMinRatio = -1;
  let bestSumRatio = -1;
  let bestBalance = 0;

  for (const cand of pareto) {
    const rA = (cand.uA - dA) / spanA;
    const rB = (cand.uB - dB) / spanB;
    const minRatio = Math.min(rA, rB);
    const sumRatio = rA + rB;
    const isBetter =
      minRatio > bestMinRatio + EPS ||
      (Math.abs(minRatio - bestMinRatio) <= EPS && sumRatio > bestSumRatio + EPS);
    if (isBetter) {
      bestMinRatio = minRatio;
      bestSumRatio = sumRatio;
      bestBalance = Math.max(0, 1 - Math.abs(rA - rB));
      best = cand;
    }
  }
  return { candidate: best, balance: round4(bestBalance) };
}

/**
 * Mediates between two bounded preference profiles over candidate allocations
 * without disclosing either party's private weights or reservation utility.
 */
export function solveMediatedBargaining(input: MediatedBargainingInput): MediatedBargainingReport {
  const issues = input.issues;
  const wA = normalizeWeights(issues, input.partyA.issueWeights);
  const wB = normalizeWeights(issues, input.partyB.issueWeights);
  const dA = clamp01(input.partyA.reservationUtility);
  const dB = clamp01(input.partyB.reservationUtility);

  const zopa: ScoredCandidate[] = [];
  for (const cand of input.candidates) {
    const uA = scoreUtility(issues, wA, cand.partyAScores);
    const uB = scoreUtility(issues, wB, cand.partyBScores);
    if (uA > dA + EPS && uB > dB + EPS) {
      zopa.push({ id: cand.id, uA, uB });
    }
  }

  if (zopa.length === 0) {
    return {
      zopaExists: false,
      zopaCount: 0,
      paretoCount: 0,
      nashProposalId: null,
      kalaiSmorodinskyProposalId: null,
      recommendedProposalId: null,
      fairnessBalanceScore: 0,
      privacyGuarantee: 'zero_raw_preference_leakage',
      mediationSummary:
        'No mutually beneficial agreement exists above both parties reservation thresholds; decline or expand creative options.',
    };
  }

  const pareto = extractParetoFrontier(zopa);
  const nash = selectNashSolution(pareto, dA, dB);
  const ks = selectKalaiSmorodinsky(pareto, dA, dB);
  const recommended = ks.candidate ?? nash;

  return {
    zopaExists: true,
    zopaCount: zopa.length,
    paretoCount: pareto.length,
    nashProposalId: nash?.id ?? null,
    kalaiSmorodinskyProposalId: ks.candidate?.id ?? null,
    recommendedProposalId: recommended?.id ?? null,
    fairnessBalanceScore: ks.balance,
    privacyGuarantee: 'zero_raw_preference_leakage',
    mediationSummary: `Found ${zopa.length} mutually beneficial option(s) (${pareto.length} Pareto-optimal); recommended fair proposal is ${recommended?.id ?? 'none'}.`,
  };
}
