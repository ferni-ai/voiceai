/**
 * Horizon-Zero H4: Real-Options & Reversibility Decision Evaluator
 *
 * Computes closed-form Gaussian real-options payoffs to separate cheap
 * two-way doors from irreversible one-way doors:
 *   - Commit now (with option to unwind at reversalCost R):
 *       EV_commit = -R + E[max(V + R, 0)],  V ~ N(mu, sigma^2)
 *   - Probe / wait (pay delayOpportunityCost c, resolve fraction rho of variance):
 *       EV_wait = beta * E[max(N(mu, rho * sigma^2), 0)] - c
 *   - Decline: EV_decline = 0
 *
 * Uses the exact truncated-normal identity E[max(Z, 0)] = m*Phi(m/s) + s*phi(m/s).
 *
 * Pure L3 domain module: zero Firestore, vendor SDK, or env-flag imports.
 * @module services/horizon-zero/option-value-simulator
 */

export interface OptionValueInput {
  readonly expectedCommitValue: number;
  readonly uncertaintyStd: number;
  readonly reversalCost: number;
  readonly delayOpportunityCost: number;
  readonly infoReductionFraction: number;
  readonly discountFactor?: number;
}

export type DoorType = 'two_way_door' | 'one_way_door';
export type OptionAction = 'commit_now' | 'probe_and_wait' | 'decline';

export interface OptionValueReport {
  readonly doorType: DoorType;
  readonly recommendedAction: OptionAction;
  readonly evCommitNow: number;
  readonly evProbeAndWait: number;
  readonly evDecline: 0;
  readonly netOptionValueOfWaiting: number;
  readonly downsideLossProbability: number;
  readonly guidanceSummary: string;
}

const INV_SQRT_2PI = 1 / Math.sqrt(2 * Math.PI);
const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;
const round4 = (v: number): number => Math.round(v * 10000) / 10000;

/** Abramowitz & Stegun 7.1.26 erf approximation (max error < 1.5e-7). */
function erfApprox(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const poly =
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t;
  return sign * (1 - poly * Math.exp(-ax * ax));
}

function normalCdf(z: number): number {
  return 0.5 * (1 + erfApprox(z / Math.SQRT2));
}

function normalPdf(z: number): number {
  return INV_SQRT_2PI * Math.exp(-0.5 * z * z);
}

/** Exact E[max(N(mean, std^2), 0)]. */
function expectedPositivePart(mean: number, std: number): number {
  if (std <= 1e-9) return Math.max(mean, 0);
  const z = mean / std;
  return mean * normalCdf(z) + std * normalPdf(z);
}

/**
 * Evaluates commit-now vs probe-and-wait vs decline via exact Gaussian real-options math.
 */
export function evaluateOptionValueDecision(input: OptionValueInput): OptionValueReport {
  const mu = clamp(input.expectedCommitValue, -100, 100);
  const sigma = clamp(input.uncertaintyStd, 0, 50);
  const reversal = clamp(input.reversalCost, 0, 100);
  const delayCost = clamp(input.delayOpportunityCost, 0, 50);
  const rho = clamp(input.infoReductionFraction, 0, 1);
  const beta = clamp(input.discountFactor ?? 0.98, 0.5, 1.0);

  const evCommitNow = -reversal + expectedPositivePart(mu + reversal, sigma);
  const infoStd = Math.sqrt(rho) * sigma;
  const evProbeAndWait = beta * expectedPositivePart(mu, infoStd) - delayCost;
  const bestImmediate = Math.max(evCommitNow, 0);
  const netOptionValueOfWaiting = evProbeAndWait - bestImmediate;
  const downsideLossProbability = sigma <= 1e-9 ? (mu < 0 ? 1 : 0) : normalCdf(-mu / sigma);

  const doorType: DoorType =
    reversal <= Math.max(1, 0.15 * Math.max(1, sigma)) ? 'two_way_door' : 'one_way_door';

  let recommendedAction: OptionAction = 'decline';
  if (evProbeAndWait > bestImmediate + 1e-6) {
    recommendedAction = 'probe_and_wait';
  } else if (evCommitNow > 1e-6) {
    recommendedAction = 'commit_now';
  }

  const guidanceSummary =
    recommendedAction === 'probe_and_wait'
      ? `One-way door exposure makes waiting valuable (+${round4(netOptionValueOfWaiting)} net option value); run a low-cost probe before committing.`
      : recommendedAction === 'commit_now'
        ? `Expected commit payoff (${round4(evCommitNow)}) beats waiting (${round4(evProbeAndWait)}); test and adjust directly.`
        : `Both immediate commitment (${round4(evCommitNow)}) and probing (${round4(evProbeAndWait)}) are below baseline; decline.`;

  return {
    doorType,
    recommendedAction,
    evCommitNow: round4(evCommitNow),
    evProbeAndWait: round4(evProbeAndWait),
    evDecline: 0,
    netOptionValueOfWaiting: round4(netOptionValueOfWaiting),
    downsideLossProbability: round4(downsideLossProbability),
    guidanceSummary,
  };
}
