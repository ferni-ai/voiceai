/**
 * Delayed-Feedback Contextual Uplift Bandit (pJITAI) + Active Inference Scorer.
 *
 * Models per-person Conditional Average Treatment Effects (CATE) across five
 * coaching moves relative to `intentional_silence` using disjoint Ridge/LinUCB
 * models with exact Sherman-Morrison O(d^2) inverse updates. Learns both which
 * framing moves downstream 24-72h behavior and when saying nothing is optimal.
 *
 * Pure L3 domain module: zero Firestore, vendor SDK, or env-flag imports.
 *
 * @module services/cognitive/causal-uplift-bandit
 */

export const COACHING_ARMS = [
  'socratic_question',
  'direct_challenge',
  'warm_reflection',
  'micro_step',
  'intentional_silence',
] as const;

export type CoachingArm = (typeof COACHING_ARMS)[number];

interface ArmModel {
  /** Inverse design matrix A_a^{-1} (d x d). */
  readonly aInv: readonly (readonly number[])[];
  /** Reward-weighted context sum b_a (d). */
  readonly b: readonly number[];
  readonly pulls: number;
}

export interface CausalUpliftBanditState {
  readonly dim: number;
  readonly alpha: number;
  readonly arms: Readonly<Record<CoachingArm, ArmModel>>;
}

interface ArmUpliftEstimate {
  readonly arm: CoachingArm;
  readonly expectedOutcome: number;
  readonly upliftVsSilence: number;
  readonly ucbScore: number;
  readonly explorationBonus: number;
  readonly pulls: number;
}

interface UpliftSelectionResult {
  readonly chosenArm: CoachingArm;
  readonly estimates: readonly ArmUpliftEstimate[];
}

export interface ActiveInferenceCandidate {
  readonly id: string;
  readonly question: string;
  /** Prior belief uncertainty in [0, 1] before asking (higher = more epistemic value). */
  readonly epistemicGain: number;
  /** Expected progress toward the person's stated goal in [0, 1]. */
  readonly pragmaticValue: number;
  /** Emotional friction / cognitive cost in [0, 1]. */
  readonly frictionCost: number;
}

function identityMatrix(dim: number, scale = 1): number[][] {
  return Array.from({ length: dim }, (_, r) =>
    Array.from({ length: dim }, (_, c) => (r === c ? scale : 0))
  );
}

function matVec(mat: readonly (readonly number[])[], x: readonly number[]): number[] {
  return mat.map((row) => {
    let s = 0;
    for (let i = 0; i < row.length; i++) s += (row[i] ?? 0) * (x[i] ?? 0);
    return s;
  });
}

function dot(a: readonly number[], b: readonly number[]): number {
  let s = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) s += (a[i] ?? 0) * (b[i] ?? 0);
  return s;
}

function makeArm(dim: number, ridgeLambda: number): ArmModel {
  return {
    aInv: identityMatrix(dim, 1 / Math.max(1e-3, ridgeLambda)),
    b: new Array<number>(dim).fill(0),
    pulls: 0,
  };
}

export function createUpliftBandit(
  dim = 5,
  alpha = 0.65,
  ridgeLambda = 1.0
): CausalUpliftBanditState {
  const d = Math.max(1, Math.min(16, Math.floor(dim)));
  return {
    dim: d,
    alpha: Math.max(0.05, Math.min(3, alpha)),
    arms: {
      socratic_question: makeArm(d, ridgeLambda),
      direct_challenge: makeArm(d, ridgeLambda),
      warm_reflection: makeArm(d, ridgeLambda),
      micro_step: makeArm(d, ridgeLambda),
      intentional_silence: makeArm(d, ridgeLambda),
    },
  };
}

function normalizeContext(context: readonly number[], dim: number): number[] {
  const out = new Array<number>(dim).fill(0);
  for (let i = 0; i < Math.min(context.length, dim); i++) {
    const v = context[i] ?? 0;
    out[i] = Number.isFinite(v) ? Math.max(-5, Math.min(5, v)) : 0;
  }
  return out;
}

/**
 * Selects the coaching move with the highest contextual upper confidence bound,
 * returning explicit CATE uplift estimates relative to `intentional_silence`.
 */
export function selectCoachingMove(
  state: CausalUpliftBanditState,
  rawContext: readonly number[]
): UpliftSelectionResult {
  const x = normalizeContext(rawContext, state.dim);
  const rawEstimates = COACHING_ARMS.map((arm) => {
    const model = state.arms[arm];
    const theta = matVec(model.aInv, model.b);
    const ax = matVec(model.aInv, x);
    const variance = Math.max(0, dot(x, ax));
    const expectedOutcome = dot(theta, x);
    const explorationBonus = state.alpha * Math.sqrt(variance);
    return {
      arm,
      expectedOutcome,
      explorationBonus,
      ucbScore: expectedOutcome + explorationBonus,
      pulls: model.pulls,
    };
  });

  const silenceBaseline =
    rawEstimates.find((e) => e.arm === 'intentional_silence')?.expectedOutcome ?? 0;

  const estimates: ArmUpliftEstimate[] = rawEstimates
    .map((e) => ({
      arm: e.arm,
      expectedOutcome: Number(e.expectedOutcome.toFixed(5)),
      upliftVsSilence: Number((e.expectedOutcome - silenceBaseline).toFixed(5)),
      ucbScore: Number(e.ucbScore.toFixed(5)),
      explorationBonus: Number(e.explorationBonus.toFixed(5)),
      pulls: e.pulls,
    }))
    .sort((a, b) => b.ucbScore - a.ucbScore);

  return {
    chosenArm: estimates[0]?.arm ?? 'intentional_silence',
    estimates,
  };
}

/**
 * Updates an arm with a delayed outcome reward (e.g. 24-72h behavioral follow-through)
 * via exact Sherman-Morrison rank-1 inverse update:
 * A_new^{-1} = A^{-1} - (A^{-1} x x^T A^{-1}) / (1 + x^T A^{-1} x)
 */
export function recordDelayedOutcome(
  state: CausalUpliftBanditState,
  arm: CoachingArm,
  rawContext: readonly number[],
  reward: number
): CausalUpliftBanditState {
  const x = normalizeContext(rawContext, state.dim);
  const r = Number.isFinite(reward) ? Math.max(-1, Math.min(1, reward)) : 0;
  const model = state.arms[arm];
  const ax = matVec(model.aInv, x);
  const denom = 1 + Math.max(0, dot(x, ax));

  const nextAInv = model.aInv.map((row, i) =>
    row.map((val, j) => val - ((ax[i] ?? 0) * (ax[j] ?? 0)) / denom)
  );
  const nextB = model.b.map((val, i) => val + r * (x[i] ?? 0));

  return {
    ...state,
    arms: {
      ...state.arms,
      [arm]: {
        aInv: nextAInv,
        b: nextB,
        pulls: model.pulls + 1,
      },
    },
  };
}

/**
 * Ranks candidate coaching questions by Active Inference Expected Free Energy
 * (higher score = lower free energy: collapses belief uncertainty while
 * advancing pragmatic goals under low emotional friction).
 */
export function rankActiveInferenceQuestions(
  candidates: readonly ActiveInferenceCandidate[],
  weights: {
    readonly epistemic?: number;
    readonly pragmatic?: number;
    readonly friction?: number;
  } = {}
): readonly (ActiveInferenceCandidate & { readonly freeEnergyReduction: number })[] {
  const wE = weights.epistemic ?? 0.5;
  const wP = weights.pragmatic ?? 0.5;
  const wF = weights.friction ?? 0.35;
  return candidates
    .map((c) => {
      const score = wE * c.epistemicGain + wP * c.pragmaticValue - wF * c.frictionCost;
      return { ...c, freeEnergyReduction: Number(score.toFixed(5)) };
    })
    .sort((a, b) => b.freeEnergyReduction - a.freeEnergyReduction);
}
