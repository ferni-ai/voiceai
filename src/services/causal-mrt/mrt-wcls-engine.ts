/**
 * Micro-Randomized Trial (MRT) Propensity Assigner &
 * Weighted and Centered Least Squares (WCLS) Causal Excursion Estimator
 *
 * Implements Boruvka / Qian / Murphy WCLS estimation for longitudinal coaching
 * JITAIs so proximal causal uplift is unbiased even under severe time-varying
 * confounding (where treatment probability p_t and outcome Y_t both depend on
 * the caller's live state S_t).
 *
 * Pure L3 domain module: zero Firestore, vendor SDK, or env-flag imports.
 *
 * @module services/causal-mrt/mrt-wcls-engine
 */

import { createHash } from 'node:crypto';

export interface MrtDecisionInput {
  userId: string;
  decisionPointId: string;
  available: boolean;
  inQuietHours: boolean;
  nudgesToday: number;
  dailyBurdenCap: number;
  /** Desired nudge probability before positivity clamping to [0.15, 0.85]. */
  targetPropensity: number;
  seed?: string;
}

interface MrtAssignment {
  eligible: boolean;
  action: 0 | 1;
  propensity: number;
  reason: 'assigned' | 'unavailable' | 'quiet_hours' | 'burden_cap_reached';
}

export interface MrtDecisionRecord {
  /** Availability indicator (1 = eligible decision point, 0 = excluded). */
  available: boolean;
  /** Treatment action: 1 = coaching nudge, 0 = intentional silence. */
  action: 0 | 1;
  /** Logged assignment propensity p_t in (0.05, 0.95). */
  propensity: number;
  /** Standardized time-varying moderator / confounder state S_t (e.g. stress in [0, 1]). */
  stateScore: number;
  /** Realized proximal outcome Y_{t+1} (e.g. 24h follow-through / mood delta). */
  outcome: number;
}

interface WclsExcursionEstimate {
  eligibleCount: number;
  marginalExcursionEffect: number;
  stateModerationSlope: number;
  standardError: number;
  ci95Low: number;
  ci95High: number;
  naiveDifferenceInMeans: number;
  policyRecommendation: 'nudge_positive' | 'silence_preferred' | 'inconclusive';
}

const MIN_PROPENSITY = 0.15;
const MAX_PROPENSITY = 0.85;

function clamp(val: number, min: number, max: number): number {
  return Number.isFinite(val) ? Math.max(min, Math.min(max, val)) : min;
}

function round4(val: number): number {
  return Number(val.toFixed(4));
}

function deterministicUnitDraw(key: string): number {
  const digest = createHash('sha256').update(key).digest();
  const int32 = digest.readUInt32BE(0);
  return int32 / 0x100000000;
}

/**
 * Assigns a bounded micro-randomized treatment (1 = nudge, 0 = intentional silence)
 * while strictly respecting availability, quiet hours, daily burden caps, and
 * positivity bounds p_t in [0.15, 0.85].
 */
export function assignMrtDecisionPoint(input: MrtDecisionInput): MrtAssignment {
  if (!input.available) {
    return { eligible: false, action: 0, propensity: 0, reason: 'unavailable' };
  }
  if (input.inQuietHours) {
    return { eligible: false, action: 0, propensity: 0, reason: 'quiet_hours' };
  }
  if (input.nudgesToday >= Math.max(0, input.dailyBurdenCap)) {
    return { eligible: false, action: 0, propensity: 0, reason: 'burden_cap_reached' };
  }
  const propensity = round4(clamp(input.targetPropensity, MIN_PROPENSITY, MAX_PROPENSITY));
  const u = deterministicUnitDraw(
    `${input.seed ?? 'mrt-v1'}:${input.userId}:${input.decisionPointId}`
  );
  const action: 0 | 1 = u < propensity ? 1 : 0;
  return { eligible: true, action, propensity, reason: 'assigned' };
}

function solveLinear4x4(matrix: number[][], rhs: number[]): number[] {
  const n = rhs.length;
  const a = matrix.map((r) => [...r]);
  const b = [...rhs];
  for (let col = 0; col < n; col += 1) {
    let pivot = col;
    for (let r = col + 1; r < n; r += 1) {
      if (Math.abs(a[r]![col]!) > Math.abs(a[pivot]![col]!)) pivot = r;
    }
    if (Math.abs(a[pivot]![col]!) < 1e-12) continue;
    [a[col], a[pivot]] = [a[pivot]!, a[col]!];
    [b[col], b[pivot]] = [b[pivot]!, b[col]!];
    const diag = a[col]![col]!;
    for (let r = col + 1; r < n; r += 1) {
      const f = a[r]![col]! / diag;
      for (let c = col; c < n; c += 1) a[r]![c] = a[r]![c]! - f * a[col]![c]!;
      b[r] = b[r]! - f * b[col]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r -= 1) {
    const diag = a[r]![r]!;
    if (Math.abs(diag) < 1e-12) continue;
    let sum = b[r]!;
    for (let c = r + 1; c < n; c += 1) sum -= a[r]![c]! * x[c]!;
    x[r] = sum / diag;
  }
  return x;
}

/**
 * Estimates proximal causal excursion effects via Weighted and Centered Least
 * Squares (WCLS): Y_t = alpha_0 + alpha_1*S_t + beta_0*(A_t - p_t) + beta_1*S_t*(A_t - p_t),
 * with IPW stabilization weights W_t = 0.5 / (A_t*p_t + (1 - A_t)*(1 - p_t)) and
 * Huber-White robust standard error on the marginal excursion effect beta_0.
 */
export function estimateWclsExcursionEffect(
  records: readonly MrtDecisionRecord[]
): WclsExcursionEstimate {
  const eligible = records.filter(
    (r) =>
      r.available &&
      Number.isFinite(r.propensity) &&
      r.propensity > 0.05 &&
      r.propensity < 0.95 &&
      Number.isFinite(r.stateScore) &&
      Number.isFinite(r.outcome)
  );
  if (eligible.length < 4) {
    return {
      eligibleCount: eligible.length,
      marginalExcursionEffect: 0,
      stateModerationSlope: 0,
      standardError: 0,
      ci95Low: 0,
      ci95High: 0,
      naiveDifferenceInMeans: 0,
      policyRecommendation: 'inconclusive',
    };
  }

  let sumA1 = 0;
  let cntA1 = 0;
  let sumA0 = 0;
  let cntA0 = 0;

  const xtwx = Array.from({ length: 4 }, () => new Array<number>(4).fill(0));
  const xtwy = new Array<number>(4).fill(0);
  const rows: Array<{ feat: number[]; w: number; y: number }> = [];

  for (const r of eligible) {
    if (r.action === 1) {
      sumA1 += r.outcome;
      cntA1 += 1;
    } else {
      sumA0 += r.outcome;
      cntA0 += 1;
    }
    const centeredA = r.action - r.propensity;
    const w = 0.5 / (r.action === 1 ? r.propensity : 1 - r.propensity);
    const feat = [1, r.stateScore, centeredA, r.stateScore * centeredA];
    rows.push({ feat, w, y: r.outcome });
    for (let i = 0; i < 4; i += 1) {
      xtwy[i] = xtwy[i]! + w * feat[i]! * r.outcome;
      for (let j = 0; j < 4; j += 1) {
        xtwx[i]![j] = xtwx[i]![j]! + w * feat[i]! * feat[j]!;
      }
    }
  }

  // Tiny ridge for numerical stability on degenerate covariate splits
  for (let i = 0; i < 4; i += 1) xtwx[i]![i] = xtwx[i]![i]! + 1e-6;
  const coefs = solveLinear4x4(xtwx, xtwy);
  const beta0 = coefs[2] ?? 0;
  const beta1 = coefs[3] ?? 0;

  // Robust Huber-White variance for beta0 via bread-meat-bread on centered treatment score
  let meat = 0;
  let bread = 0;
  for (const row of rows) {
    const pred =
      coefs[0]! * row.feat[0]! +
      coefs[1]! * row.feat[1]! +
      coefs[2]! * row.feat[2]! +
      coefs[3]! * row.feat[3]!;
    const resid = row.y - pred;
    const score = row.w * row.feat[2]! * resid;
    meat += score * score;
    bread += row.w * row.feat[2]! * row.feat[2]!;
  }
  const se = bread > 1e-9 ? Math.sqrt(meat) / bread : 0;
  const ci95Low = beta0 - 1.96 * se;
  const ci95High = beta0 + 1.96 * se;
  const naiveDiff = cntA1 > 0 && cntA0 > 0 ? sumA1 / cntA1 - sumA0 / cntA0 : 0;

  let policyRecommendation: 'nudge_positive' | 'silence_preferred' | 'inconclusive' =
    'inconclusive';
  if (ci95Low > 0.02) policyRecommendation = 'nudge_positive';
  else if (ci95High < -0.02) policyRecommendation = 'silence_preferred';

  return {
    eligibleCount: eligible.length,
    marginalExcursionEffect: round4(beta0),
    stateModerationSlope: round4(beta1),
    standardError: round4(se),
    ci95Low: round4(ci95Low),
    ci95High: round4(ci95High),
    naiveDifferenceInMeans: round4(naiveDiff),
    policyRecommendation,
  };
}
