/**
 * Post-Frontier P4 (Pillar 6) — Differentially Private Federated Causal Wisdom
 *
 * Implements (epsilon, delta)-DP clipped Gaussian-mechanism aggregation using
 * cryptographic randomness (`node:crypto`), per-edge contributor-count L2
 * sensitivity, exact basic composition across K released edges (eps/K, delta/K),
 * and zero-leakage public-bound priorVariance, paired with conjugate
 * Normal-Normal Hierarchical-Bayes shrinkage into the Personal SCM.
 *
 * Pure L3 domain module: zero Firestore, vendor SDK, or env-flag imports.
 * @module services/post-frontier/dp-federated-causal
 */

import { randomBytes } from 'node:crypto';

export interface FederatedCausalContributor {
  readonly edgeEffects: Readonly<Record<string, number>>;
}

export interface DpAggregationInput {
  readonly archetypeId: string;
  readonly contributors: readonly FederatedCausalContributor[];
  readonly epsilon?: number;
  readonly delta?: number;
  readonly clipNorm?: number;
  readonly minCohortSize?: number;
}

export interface ArchetypeCausalPriorEdge {
  readonly mean: number;
  readonly priorVariance: number;
  readonly contributorCount: number;
  readonly edgeNoiseSigma?: number;
}

interface DpPrivacyGuarantee {
  readonly epsilon: number;
  readonly delta: number;
  readonly perEdgeEpsilon: number;
  readonly perEdgeDelta: number;
  readonly releasedEdgeCount: number;
  readonly clipNorm: number;
  readonly cohortSize: number;
  readonly minCohortSize: number;
  readonly kAnonymitySatisfied: boolean;
  readonly piiTransmitted: false;
}

interface DpAggregationResult {
  readonly archetypeId: string;
  readonly released: boolean;
  readonly archetypePrior: Readonly<Record<string, ArchetypeCausalPriorEdge>>;
  readonly privacyGuarantee: DpPrivacyGuarantee;
  readonly reason: string;
}

export interface PersonalEdgeObservation {
  readonly edgeKey: string;
  readonly observedMean: number;
  readonly observationVariance: number;
  readonly sampleCount: number;
}

export interface HierarchicalShrinkageInput {
  readonly archetypePrior: Readonly<Record<string, ArchetypeCausalPriorEdge>>;
  readonly personalObservations: readonly PersonalEdgeObservation[];
}

type ShrinkageRegime = 'day1_cold_start' | 'hybrid_shrunk' | 'personalized_scm';

interface ShrunkCausalEdge {
  readonly edgeKey: string;
  readonly posteriorMean: number;
  readonly posteriorStd: number;
  readonly personalWeight: number;
  readonly priorMean: number;
  readonly observedMean: number | null;
  readonly sampleCount: number;
  readonly regime: ShrinkageRegime;
}

interface HierarchicalShrinkageResult {
  readonly edges: readonly ShrunkCausalEdge[];
  readonly averagePersonalWeight: number;
  readonly overallRegime: ShrinkageRegime;
}

const round5 = (v: number): number => Number(v.toFixed(5));
const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));

/** Cryptographically secure uniform (0, 1) via node:crypto randomBytes. */
function cryptoUniform(): number {
  const buf = randomBytes(6);
  const int48 = buf.readUIntBE(0, 6);
  return (int48 + 0.5) / 281474976710656;
}

/** Cryptographically secure N(0, 1) Box-Muller sample (never caller-seedable). */
function sampleCryptoGaussian(): number {
  const u1 = Math.max(1e-12, cryptoUniform());
  const u2 = cryptoUniform();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/**
 * Aggregates anonymized per-user causal edge effects under (epsilon, delta)-DP:
 * - L2 per-contributor clipping to `clipNorm`
 * - k-anonymity floor (`minCohortSize >= 5`)
 * - Basic composition across K released edges: eps_edge = eps / K, delta_edge = delta / K
 * - Per-edge sensitivity Delta_2(e) = 2 * clipNorm / n_e (calibrated to that edge's own n_e)
 * - Public-only priorVariance = clipNorm^2 / 3 + sigma_e^2 (zero un-noised variance leakage)
 */
export function aggregateDpCausalGradients(input: DpAggregationInput): DpAggregationResult {
  const epsilon = clamp(input.epsilon ?? 1.0, 0.05, 10.0);
  const delta = clamp(input.delta ?? 1e-5, 1e-9, 1e-2);
  const clipNorm = clamp(input.clipNorm ?? 0.5, 0.05, 5.0);
  const minCohortSize = Math.max(5, Math.floor(input.minCohortSize ?? 10));
  const cohortSize = input.contributors.length;
  const archetypeId = input.archetypeId.trim().slice(0, 64) || 'general_archetype';

  if (cohortSize < minCohortSize) {
    return {
      archetypeId,
      released: false,
      archetypePrior: {},
      privacyGuarantee: {
        epsilon: round5(epsilon),
        delta,
        perEdgeEpsilon: round5(epsilon),
        perEdgeDelta: delta,
        releasedEdgeCount: 0,
        clipNorm: round5(clipNorm),
        cohortSize,
        minCohortSize,
        kAnonymitySatisfied: false,
        piiTransmitted: false,
      },
      reason: `Cohort size (${cohortSize}) is below k-anonymity minimum (${minCohortSize}); refusing prior release.`,
    };
  }

  const sums = new Map<string, number>();
  const counts = new Map<string, number>();

  for (const c of input.contributors) {
    let normSq = 0;
    const entries: Array<[string, number]> = [];
    for (const [k, raw] of Object.entries(c.edgeEffects)) {
      if (k.trim() && typeof raw === 'number' && Number.isFinite(raw)) {
        normSq += raw * raw;
        entries.push([k, raw]);
      }
    }
    const norm = Math.sqrt(normSq);
    const scale = norm > clipNorm ? clipNorm / norm : 1;
    for (const [k, val] of entries) {
      const clipped = val * scale;
      sums.set(k, (sums.get(k) ?? 0) + clipped);
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
  }

  const eligibleKeys = [...counts.entries()]
    .filter(([, n]) => n >= minCohortSize)
    .map(([k]) => k)
    .sort();
  const kCount = Math.max(1, eligibleKeys.length);
  const perEdgeEpsilon = epsilon / kCount;
  const perEdgeDelta = delta / kCount;

  const archetypePrior: Record<string, ArchetypeCausalPriorEdge> = {};
  for (const k of eligibleKeys) {
    const n = counts.get(k) ?? minCohortSize;
    const rawMean = (sums.get(k) ?? 0) / n;
    const edgeSensitivity = (2 * clipNorm) / n;
    const edgeNoiseSigma =
      (edgeSensitivity * Math.sqrt(2 * Math.log(1.25 / perEdgeDelta))) / perEdgeEpsilon;
    const noisyMean = rawMean + sampleCryptoGaussian() * edgeNoiseSigma;
    // Public bound on bounded [-clipNorm, clipNorm] variance + DP noise variance: leaks 0 private bits
    const publicPriorVar = (clipNorm * clipNorm) / 3 + edgeNoiseSigma * edgeNoiseSigma;
    archetypePrior[k] = {
      mean: round5(noisyMean),
      priorVariance: round5(publicPriorVar),
      contributorCount: n,
      edgeNoiseSigma: round5(edgeNoiseSigma),
    };
  }

  return {
    archetypeId,
    released: true,
    archetypePrior,
    privacyGuarantee: {
      epsilon: round5(epsilon),
      delta,
      perEdgeEpsilon: round5(perEdgeEpsilon),
      perEdgeDelta,
      releasedEdgeCount: eligibleKeys.length,
      clipNorm: round5(clipNorm),
      cohortSize,
      minCohortSize,
      kAnonymitySatisfied: true,
      piiTransmitted: false,
    },
    reason: `Released (${round5(epsilon)}, ${delta})-DP federated causal prior across ${cohortSize} anonymized contributors (${eligibleKeys.length} composed edge(s)).`,
  };
}

/**
 * Conjugate Normal-Normal Hierarchical-Bayes shrinkage combining the DP-federated
 * archetype prior with an individual user's Personal SCM observations.
 */
export function shrinkPersonalScmWithPrior(
  input: HierarchicalShrinkageInput
): HierarchicalShrinkageResult {
  const obsByEdge = new Map<string, PersonalEdgeObservation>();
  for (const obs of input.personalObservations) {
    obsByEdge.set(obs.edgeKey, obs);
  }
  const allKeys = [...new Set([...Object.keys(input.archetypePrior), ...obsByEdge.keys()])].sort();

  const edges: ShrunkCausalEdge[] = [];
  for (const edgeKey of allKeys) {
    const prior = input.archetypePrior[edgeKey];
    const obs = obsByEdge.get(edgeKey);
    const n = Math.max(0, Math.floor(obs?.sampleCount ?? 0));
    const obsVar = Math.max(1e-4, obs?.observationVariance ?? 0.25);
    const priorVar = Math.max(1e-4, prior?.priorVariance ?? 0.25);
    const priorMean = prior?.mean ?? 0;

    const priorPrec = prior ? 1 / priorVar : 0;
    const obsPrec = n > 0 ? n / obsVar : 0;
    const totalPrec = priorPrec + obsPrec;

    const personalWeight = totalPrec > 0 ? obsPrec / totalPrec : 0;
    const posteriorMean =
      totalPrec > 0
        ? (priorPrec * priorMean + obsPrec * (obs?.observedMean ?? priorMean)) / totalPrec
        : priorMean;
    const posteriorStd = totalPrec > 0 ? Math.sqrt(1 / totalPrec) : Math.sqrt(priorVar);

    const regime: ShrinkageRegime =
      personalWeight < 0.15
        ? 'day1_cold_start'
        : personalWeight < 0.75
          ? 'hybrid_shrunk'
          : 'personalized_scm';

    edges.push({
      edgeKey,
      posteriorMean: round5(posteriorMean),
      posteriorStd: round5(posteriorStd),
      personalWeight: round5(personalWeight),
      priorMean: round5(priorMean),
      observedMean: n > 0 && obs ? round5(obs.observedMean) : null,
      sampleCount: n,
      regime,
    });
  }

  const averagePersonalWeight =
    edges.length > 0
      ? round5(edges.reduce((acc, e) => acc + e.personalWeight, 0) / edges.length)
      : 0;
  const overallRegime: ShrinkageRegime =
    averagePersonalWeight < 0.15
      ? 'day1_cold_start'
      : averagePersonalWeight < 0.75
        ? 'hybrid_shrunk'
        : 'personalized_scm';

  return { edges, averagePersonalWeight, overallRegime };
}
