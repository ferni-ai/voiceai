/**
 * Surprise-Gated Memory Encoder (Titans / Test-Time Training Paradigm).
 *
 * Gates episodic memory writes by information-theoretic surprise: KL divergence
 * between observed and expected distributions plus standardized numeric
 * prediction error. Routine expected interactions are skipped or compressed;
 * genuinely novel shifts trigger deep encoding and belief-drift updates.
 *
 * Pure L3 domain module: zero Firestore, vendor SDK, or env-flag imports.
 *
 * @module services/sleep-consolidation/surprise-gate
 */

export interface BeliefExpectation {
  /** Expected categorical distribution (e.g. affect or topic probabilities summing to ~1). */
  readonly expectedDist: Readonly<Record<string, number>>;
  /** Expected mean of a continuous behavioral/affective scalar (optional). */
  readonly expectedMean?: number;
  /** Expected std dev (> 0) for the continuous scalar. */
  readonly expectedStd?: number;
}

export interface SurpriseObservation {
  /** Observed categorical distribution over the same keys. */
  readonly observedDist: Readonly<Record<string, number>>;
  /** Observed continuous scalar (optional). */
  readonly observedValue?: number;
  /** Explicit high-stakes signal (e.g. life event, explicit "remember this"). */
  readonly explicitImportance?: number;
}

interface SurpriseDecision {
  readonly klDivergence: number;
  readonly predictionZScore: number;
  readonly surpriseScore: number;
  readonly writeStrength: number;
  readonly action: 'skip_routine' | 'compress_gist' | 'deep_encode';
  readonly triggerBeliefDrift: boolean;
}

const EPS = 1e-6;

function normalizeDist(dist: Readonly<Record<string, number>>, keys: readonly string[]): number[] {
  const raw = keys.map((k) => Math.max(EPS, dist[k] ?? 0));
  const sum = raw.reduce((a, b) => a + b, 0);
  return raw.map((v) => v / sum);
}

/**
 * Computes KL(observed || expected) in nats plus standardized scalar prediction
 * error, mapping combined surprise into a bounded [0, 1] write strength.
 */
export function evaluateSurpriseGate(
  prior: BeliefExpectation,
  obs: SurpriseObservation
): SurpriseDecision {
  const keySet = new Set<string>([
    ...Object.keys(prior.expectedDist),
    ...Object.keys(obs.observedDist),
  ]);
  const keys = Array.from(keySet);

  let kl = 0;
  if (keys.length > 0) {
    const p = normalizeDist(obs.observedDist, keys);
    const q = normalizeDist(prior.expectedDist, keys);
    for (let i = 0; i < keys.length; i++) {
      const pi = p[i] ?? EPS;
      const qi = q[i] ?? EPS;
      kl += pi * Math.log(pi / qi);
    }
  }
  kl = Math.max(0, kl);

  let zScore = 0;
  if (
    typeof prior.expectedMean === 'number' &&
    typeof obs.observedValue === 'number' &&
    Number.isFinite(prior.expectedMean) &&
    Number.isFinite(obs.observedValue)
  ) {
    const std = Math.max(0.05, prior.expectedStd ?? 0.2);
    zScore = Math.abs(obs.observedValue - prior.expectedMean) / std;
  }

  // Smoothly saturate KL + z-score into [0, 1] via 1 - exp(-s).
  const rawSurprise = kl * 0.9 + Math.min(4, zScore) * 0.25;
  const statisticalSurprise = 1 - Math.exp(-rawSurprise);
  const explicitBoost = Math.max(0, Math.min(1, obs.explicitImportance ?? 0));
  const surpriseScore = Math.max(statisticalSurprise, explicitBoost);

  let action: SurpriseDecision['action'];
  let writeStrength: number;
  if (surpriseScore < 0.18) {
    action = 'skip_routine';
    writeStrength = 0;
  } else if (surpriseScore < 0.52) {
    action = 'compress_gist';
    writeStrength = Number((surpriseScore * 0.7).toFixed(4));
  } else {
    action = 'deep_encode';
    writeStrength = Number(Math.min(1, 0.5 + surpriseScore * 0.5).toFixed(4));
  }

  return {
    klDivergence: Number(kl.toFixed(5)),
    predictionZScore: Number(zScore.toFixed(4)),
    surpriseScore: Number(surpriseScore.toFixed(4)),
    writeStrength,
    action,
    triggerBeliefDrift: surpriseScore >= 0.65,
  };
}
