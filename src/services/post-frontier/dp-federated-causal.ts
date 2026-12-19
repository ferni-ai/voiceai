/**
 * Post-Frontier P4 (Pillar 6) — Differentially Private Federated Causal Wisdom
 *
 * Implements (epsilon, delta)-DP clipped Gaussian-mechanism aggregation over
 * anonymized causal gradient summaries (zero raw memories or PII transmitted)
 * paired with conjugate Normal-Normal Hierarchical-Bayes shrinkage so Day-1
 * cold-start users inherit collective causal wisdom that smoothly personalizes
 * into their unique Personal SCM as their own observations grow.
 *
 * Pure L3 domain module: zero Firestore, vendor SDK, or env-flag imports.
 * @module services/post-frontier/dp-federated-causal
 */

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
  /** Optional deterministic seed for reproducible auditing and verification. */
  readonly noiseSeed?: number;
}

export interface ArchetypeCausalPriorEdge {
  readonly mean: number;
  readonly priorVariance: number;
  readonly contributorCount: number;
}

interface DpPrivacyGuarantee {
  readonly epsilon: number;
  readonly delta: number;
  readonly clipNorm: number;
  readonly l2Sensitivity: number;
  readonly noiseSigma: number;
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

/** Deterministic Mulberry32 PRNG + Box-Muller transform for reproducible DP audits. */
function makeGaussianSampler(seed?: number): () => number {
  let state = (seed !== undefined ? Math.floor(seed) : Date.now()) >>> 0;
  const nextUniform = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (((t ^ (t >>> 14)) >>> 0) + 0.5) / 4294967296;
  };
  return () => {
    const u1 = Math.max(1e-12, nextUniform());
    const u2 = nextUniform();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  };
}

/**
 * Aggregates anonymized per-user causal edge effects under (epsilon, delta)-DP
 * using L2 per-contributor clipping + Gaussian mechanism + k-anonymity floor.
 */
export function aggregateDpCausalGradients(input: DpAggregationInput): DpAggregationResult {
  const epsilon = clamp(input.epsilon ?? 1.0, 0.05, 10.0);
  const delta = clamp(input.delta ?? 1e-5, 1e-9, 1e-2);
  const clipNorm = clamp(input.clipNorm ?? 0.5, 0.05, 5.0);
  const minCohortSize = Math.max(5, Math.floor(input.minCohortSize ?? 10));
  const cohortSize = input.contributors.length;
  const archetypeId = input.archetypeId.trim().slice(0, 64) || 'general_archetype';

  const l2Sensitivity = cohortSize > 0 ? (2 * clipNorm) / cohortSize : 2 * clipNorm;
  const noiseSigma = (l2Sensitivity * Math.sqrt(2 * Math.log(1.25 / delta))) / epsilon;

  if (cohortSize < minCohortSize) {
    return {
      archetypeId,
      released: false,
      archetypePrior: {},
      privacyGuarantee: {
        epsilon: round5(epsilon),
        delta,
        clipNorm: round5(clipNorm),
        l2Sensitivity: round5(l2Sensitivity),
        noiseSigma: round5(noiseSigma),
        cohortSize,
        minCohortSize,
        kAnonymitySatisfied: false,
        piiTransmitted: false,
      },
      reason: `Cohort size (${cohortSize}) is below k-anonymity minimum (${minCohortSize}); refusing prior release.`,
    };
  }

  const edgeSet = new Set<string>();
  for (const c of input.contributors) {
    for (const key of Object.keys(c.edgeEffects)) {
      if (key.trim()) edgeSet.add(key);
    }
  }
  const edgeKeys = [...edgeSet].sort();

  const sums = new Map<string, number>();
  const sqSums = new Map<string, number>();
  const counts = new Map<string, number>();

  for (const c of input.contributors) {
    let normSq = 0;
    const entries: Array<[string, number]> = [];
    for (const k of edgeKeys) {
      const raw = c.edgeEffects[k];
      if (typeof raw === 'number' && Number.isFinite(raw)) {
        normSq += raw * raw;
        entries.push([k, raw]);
      }
    }
    const norm = Math.sqrt(normSq);
    const scale = norm > clipNorm ? clipNorm / norm : 1;
    for (const [k, val] of entries) {
      const clipped = val * scale;
      sums.set(k, (sums.get(k) ?? 0) + clipped);
      sqSums.set(k, (sqSums.get(k) ?? 0) + clipped * clipped);
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
  }

  const gaussian = makeGaussianSampler(input.noiseSeed);
  const archetypePrior: Record<string, ArchetypeCausalPriorEdge> = {};

  for (const k of edgeKeys) {
    const n = counts.get(k) ?? 0;
    if (n < minCohortSize) continue;
    const rawMean = (sums.get(k) ?? 0) / n;
    const noisyMean = rawMean + gaussian() * noiseSigma;
    const empiricalVar = Math.max(0.01, (sqSums.get(k) ?? 0) / n - rawMean * rawMean);
    const totalPriorVar = empiricalVar + noiseSigma * noiseSigma;
    archetypePrior[k] = {
      mean: round5(noisyMean),
      priorVariance: round5(totalPriorVar),
      contributorCount: n,
    };
  }

  return {
    archetypeId,
    released: true,
    archetypePrior,
    privacyGuarantee: {
      epsilon: round5(epsilon),
      delta,
      clipNorm: round5(clipNorm),
      l2Sensitivity: round5(l2Sensitivity),
      noiseSigma: round5(noiseSigma),
      cohortSize,
      minCohortSize,
      kAnonymitySatisfied: true,
      piiTransmitted: false,
    },
    reason: `Released (${round5(epsilon)}, ${delta})-DP federated causal prior across ${cohortSize} anonymized contributors.`,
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
