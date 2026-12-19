/**
 * Reversibility & Option-Value Evaluator (canonical `decisions` domain helper)
 *
 * Colocated with `frameworks.ts` (the Reversibility Test) so the `decisions`
 * domain keeps one single one-way vs. two-way door definition. Computes exact
 * truncated-normal payoffs and exposes qualitative bands so voice guidance
 * never fabricates false decimal precision from caller-estimated figures.
 *
 * @module tools/domains/decisions/reversibility-evaluator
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
export type OptionAction = 'commit_now' | 'probe_and_wait' | 'hold_back';
export type DownsideBand = 'low' | 'moderate' | 'high';

export interface OptionValueReport {
  readonly doorType: DoorType;
  readonly recommendedAction: OptionAction;
  readonly downsideBand: DownsideBand;
  readonly evCommitNow: number;
  readonly evProbeAndWait: number;
  readonly evDecline: 0;
  readonly netOptionValueOfWaiting: number;
  readonly guidanceSummary: string;
}

const INV_SQRT_2PI = 1 / Math.sqrt(2 * Math.PI);
const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;
const round2 = (v: number): number => Math.round(v * 100) / 100;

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
 * Evaluates commit-now vs. probe-and-wait vs. holding back via Gaussian real-options math.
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
  const downsideProb = sigma <= 1e-9 ? (mu < 0 ? 1 : 0) : normalCdf(-mu / sigma);

  const doorType: DoorType =
    reversal <= Math.max(1, 0.15 * Math.max(1, sigma)) ? 'two_way_door' : 'one_way_door';

  const downsideBand: DownsideBand =
    downsideProb < 0.25 ? 'low' : downsideProb < 0.55 ? 'moderate' : 'high';

  let recommendedAction: OptionAction = 'hold_back';
  if (evProbeAndWait > bestImmediate + 1e-6) {
    recommendedAction = 'probe_and_wait';
  } else if (evCommitNow > 1e-6) {
    recommendedAction = 'commit_now';
  }

  let guidanceSummary: string;
  if (recommendedAction === 'probe_and_wait') {
    guidanceSummary =
      doorType === 'one_way_door'
        ? 'High reversal cost makes waiting valuable — consider a small, low-cost probe before committing.'
        : 'Even as a reversible choice, gathering a little more clarity looks worth the small delay before committing.';
  } else if (recommendedAction === 'commit_now') {
    guidanceSummary =
      doorType === 'two_way_door'
        ? 'Low reversal cost favors testing this directly and adjusting as you learn.'
        : 'Upside outweighs the value of waiting, though high reversal cost still warrants a clear fallback plan.';
  } else {
    guidanceSummary =
      'On the numbers shared, downside risk outweighs both committing now and paying to wait — worth rethinking or reshaping the option.';
  }

  return {
    doorType,
    recommendedAction,
    downsideBand,
    evCommitNow: round2(evCommitNow),
    evProbeAndWait: round2(evProbeAndWait),
    evDecline: 0,
    netOptionValueOfWaiting: round2(netOptionValueOfWaiting),
    guidanceSummary,
  };
}
