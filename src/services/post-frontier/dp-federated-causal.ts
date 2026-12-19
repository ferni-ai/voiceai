/**
 * Post-Frontier P4 (Pillar 6) — Differentially Private Federated Causal Wisdom
 *
 * Implements (epsilon, delta)-DP aggregation over a fixed, public candidate
 * edge schema (`publicEdgeKeys`, chosen prior to inspecting cohort data) using:
 * - Cryptographic Gaussian noise (`node:crypto` randomBytes, never seedable)
 * - Exact basic composition across 2*K queries (noisy count + noisy clipped sum
 *   per public edge): eps_q = eps / (2K), delta_q = delta / (2K)
 * - Post-processing release gate (`noisyCount >= minCohortSize`): never reveals
 *   exact contributor counts or deterministic threshold crossings
 * - Public-only `priorVariance = clipNorm^2 / 3 + (sumSigma / minCohortSize)^2`
 * - Conjugate Normal-Normal Hierarchical-Bayes shrinkage into the Personal SCM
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
  /** Fixed public edge schema chosen before inspecting contributor data. */
  readonly publicEdgeKeys: readonly string[];
  readonly contributors: readonly FederatedCausalContributor[];
  readonly epsilon?: number;
  readonly delta?: number;
  readonly clipNorm?: number;
  readonly minCohortSize?: number;
}

export interface ArchetypeCausalPriorEdge {
  readonly mean: number;
  readonly priorVariance: number;
  readonly noisyContributorCount: number;
  readonly edgeNoiseSigma?: number;
}

interface DpPrivacyGuarantee {
  readonly epsilon: number;
  readonly delta: number;
  readonly perQueryEpsilon: number;
  readonly perQueryDelta: number;
  readonly candidateEdgeCount: number;
  readonly countNoiseSigma: number;
  readonly sumNoiseSigma: number;
  readonly clipNorm: number;
  readonly minCohortSize: number;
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

function cryptoUniform(): number {
  const buf = randomBytes(6);
  const int48 = buf.readUIntBE(0, 6);
  return (int48 + 0.5) / 281474976710656;
}

function sampleCryptoGaussian(): number {
  const u1 = Math.max(1e-12, cryptoUniform());
  const u2 = cryptoUniform();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/**
 * Aggregates anonymized per-contributor causal edge effects under (epsilon, delta)-DP
 * over a fixed public edge schema using noisy count thresholding and noisy clipped sums.
 */
export function aggregateDpCausalGradients(input: DpAggregationInput): DpAggregationResult {
  const epsilon = clamp(input.epsilon ?? 1.0, 0.05, 10.0);
  const delta = clamp(input.delta ?? 1e-5, 1e-9, 1e-2);
  const clipNorm = clamp(input.clipNorm ?? 0.5, 0.05, 5.0);
  const minCohortSize = Math.max(5, Math.floor(input.minCohortSize ?? 10));
  const archetypeId = input.archetypeId.trim().slice(0, 64) || 'general_archetype';

  const schemaKeys = [...new Set(input.publicEdgeKeys.map((k) => k.trim()).filter(Boolean))].sort();
  const kCount = Math.max(1, schemaKeys.length);
  const perQueryEpsilon = epsilon / (2 * kCount);
  const perQueryDelta = delta / (2 * kCount);
  const gaussianFactor = Math.sqrt(2 * Math.log(1.25 / perQueryDelta)) / perQueryEpsilon;

  // Replace-one L2 sensitivity: count changes by at most 1; L2-clipped sum by at most 2 * clipNorm
  const countNoiseSigma = 1 * gaussianFactor;
  const sumNoiseSigma = 2 * clipNorm * gaussianFactor;

  const schemaSet = new Set(schemaKeys);
  const sums = new Map<string, number>();
  const counts = new Map<string, number>();

  for (const c of input.contributors) {
    let normSq = 0;
    const entries: Array<[string, number]> = [];
    for (const [k, raw] of Object.entries(c.edgeEffects)) {
      if (schemaSet.has(k) && typeof raw === 'number' && Number.isFinite(raw)) {
        normSq += raw * raw;
        entries.push([k, raw]);
      }
    }
    const norm = Math.sqrt(normSq);
    const scale = norm > clipNorm ? clipNorm / norm : 1;
    for (const [k, val] of entries) {
      sums.set(k, (sums.get(k) ?? 0) + val * scale);
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
  }

  // Public-only noise and variance bounds (strictly independent of private data)
  const edgeMeanSigma = sumNoiseSigma / minCohortSize;
  const publicPriorVar = (clipNorm * clipNorm) / 3 + edgeMeanSigma * edgeMeanSigma;

  const archetypePrior: Record<string, ArchetypeCausalPriorEdge> = {};
  for (const k of schemaKeys) {
    const noisyCount = (counts.get(k) ?? 0) + sampleCryptoGaussian() * countNoiseSigma;
    const noisySum = (sums.get(k) ?? 0) + sampleCryptoGaussian() * sumNoiseSigma;
    // Post-processing release gate on DP-noised count (never deterministic at exact floor)
    if (noisyCount >= minCohortSize) {
      const dpMean = clamp(noisySum / noisyCount, -clipNorm, clipNorm);
      archetypePrior[k] = {
        mean: round5(dpMean),
        priorVariance: round5(publicPriorVar),
        noisyContributorCount: round5(noisyCount),
        edgeNoiseSigma: round5(edgeMeanSigma),
      };
    }
  }

  const released = Object.keys(archetypePrior).length > 0;
  return {
    archetypeId,
    released,
    archetypePrior,
    privacyGuarantee: {
      epsilon: round5(epsilon),
      delta,
      perQueryEpsilon: round5(perQueryEpsilon),
      perQueryDelta,
      candidateEdgeCount: schemaKeys.length,
      countNoiseSigma: round5(countNoiseSigma),
      sumNoiseSigma: round5(sumNoiseSigma),
      clipNorm: round5(clipNorm),
      minCohortSize,
      piiTransmitted: false,
    },
    reason: released
      ? `Released (${round5(epsilon)}, ${delta})-DP federated causal prior over ${schemaKeys.length} fixed public edge(s).`
      : `No public edge cleared noisy count threshold (${minCohortSize}) under (${round5(epsilon)}, ${delta})-DP.`,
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
