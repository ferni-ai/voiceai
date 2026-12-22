/**
 * Post-Frontier P1 — Active Inference & Expected Free Energy G(pi) Policy Engine
 *
 * Unifies epistemic curiosity (asking a surgical question), pragmatic action
 * (proposing a micro-move or reflection), and silence restraint under a single
 * discrete-state variational Expected Free Energy objective (Friston FEP):
 *
 *   G(pi) = -E_{q(o|pi)}[ KL(q(s|o,pi) || q(s)) ]   (Epistemic Information Gain)
 *           + KL(q(o|pi) || p*(o))                   (Pragmatic Risk vs Flourishing Prior)
 *           + interactionCost(pi)
 *
 * Pure L3 domain module: zero Firestore, vendor SDK, or env-flag imports.
 *
 * @module services/post-frontier/active-inference-efe
 */

export const LATENT_STATES = [
  'calm_focused',
  'strained_overloaded',
  'seeking_clarity',
  'celebrating_momentum',
  'avoidant_stuck',
] as const;
export type LatentHumanState = (typeof LATENT_STATES)[number];

const OUTCOME_MODALITIES = [
  'deep_clarity',
  'restored_calm',
  'autonomous_action',
  'warm_connection',
  'overload_friction',
] as const;
type OutcomeModality = (typeof OUTCOME_MODALITIES)[number];

const POLICY_ARMS = [
  'ask_surgical_question',
  'propose_micro_action',
  'offer_warm_reflection',
  'run_background_prep',
  'hold_silence',
] as const;
type ActiveInferencePolicy = (typeof POLICY_ARMS)[number];

export interface CandidateEpistemicQuestion {
  readonly id: string;
  readonly text: string;
  /** Expected likelihood profile over states if caller answers affirmatively (0..1 per state). */
  readonly diagnosticWeights: Readonly<Partial<Record<LatentHumanState, number>>>;
}

export interface ActiveInferenceInput {
  /** Posterior belief distribution over latent human states (normalized internally). */
  readonly stateBelief: Readonly<Partial<Record<LatentHumanState, number>>>;
  /** Optional flourishing preference prior over outcomes (defaults to healthy flourishing prior). */
  readonly preferencePrior?: Readonly<Partial<Record<OutcomeModality, number>>>;
  /** Inverse temperature (precision gamma) for softmax policy selection (default 4.0). */
  readonly precisionGamma?: number;
  /** Multiplier on conversational interruption cost (e.g. 2.0 during high fatigue/DND). */
  readonly interruptionCostMultiplier?: number;
  /** Optional candidate questions to rank by expected information gain. */
  readonly candidateQuestions?: readonly CandidateEpistemicQuestion[];
  /** Fail-closed hold (crisis/support/minor): forces `hold_silence` with zero coaching. */
  readonly safetyHold?: boolean;
}

interface PolicyEfeBreakdown {
  readonly policy: ActiveInferencePolicy;
  readonly expectedFreeEnergy: number;
  readonly epistemicValue: number;
  readonly pragmaticRisk: number;
  readonly interactionCost: number;
  readonly probability: number;
}

interface ActiveInferenceDecision {
  readonly selectedPolicy: ActiveInferencePolicy;
  readonly beliefEntropy: number;
  readonly safetySuppressed: boolean;
  readonly policies: readonly PolicyEfeBreakdown[];
  readonly topQuestion?: {
    readonly id: string;
    readonly text: string;
    readonly infoGainNats: number;
  };
  readonly rationale: string;
}

const EPS = 1e-9;

const DEFAULT_FLOURISHING_PRIOR: Record<OutcomeModality, number> = {
  deep_clarity: 0.28,
  restored_calm: 0.28,
  autonomous_action: 0.24,
  warm_connection: 0.19,
  overload_friction: 0.01,
};

const BASE_INTERACTION_COST: Record<ActiveInferencePolicy, number> = {
  ask_surgical_question: 0.06,
  propose_micro_action: 0.05,
  offer_warm_reflection: 0.05,
  run_background_prep: 0.03,
  hold_silence: 0.0,
};

/**
 * Policy-conditioned generative likelihood matrices P(o | s, pi).
 * Rows correspond to LATENT_STATES; columns to OUTCOME_MODALITIES.
 */
const LIKELIHOOD_BY_POLICY: Record<ActiveInferencePolicy, ReadonlyArray<readonly number[]>> = {
  // Distinct per-state outcome signatures -> high epistemic info gain when belief entropy is high
  ask_surgical_question: [
    [0.12, 0.1, 0.68, 0.08, 0.02], // calm_focused -> clarifies action path
    [0.04, 0.06, 0.04, 0.06, 0.8], // strained_overloaded -> questioning adds friction
    [0.74, 0.1, 0.08, 0.07, 0.01], // seeking_clarity -> deep clarity
    [0.08, 0.08, 0.12, 0.7, 0.02], // celebrating_momentum -> warm connection
    [0.12, 0.72, 0.08, 0.07, 0.01], // avoidant_stuck -> restores calm clarity
  ],
  propose_micro_action: [
    [0.27, 0.26, 0.27, 0.19, 0.01], // calm_focused -> optimal flourishing alignment
    [0.04, 0.05, 0.06, 0.05, 0.8], // strained_overloaded -> severe overload risk
    [0.16, 0.14, 0.3, 0.12, 0.28], // seeking_clarity -> premature action risk
    [0.2, 0.18, 0.34, 0.24, 0.04], // celebrating_momentum
    [0.16, 0.14, 0.34, 0.12, 0.24], // avoidant_stuck
  ],
  offer_warm_reflection: [
    [0.2, 0.22, 0.18, 0.28, 0.12],
    [0.16, 0.44, 0.08, 0.24, 0.08], // strained_overloaded
    [0.22, 0.24, 0.14, 0.26, 0.14],
    [0.26, 0.26, 0.24, 0.23, 0.01], // celebrating_momentum -> strong warm connection
    [0.24, 0.3, 0.2, 0.24, 0.02],
  ],
  run_background_prep: [
    [0.24, 0.22, 0.26, 0.16, 0.12],
    [0.16, 0.34, 0.16, 0.16, 0.18],
    [0.26, 0.24, 0.2, 0.16, 0.14],
    [0.2, 0.2, 0.26, 0.22, 0.12],
    [0.22, 0.24, 0.22, 0.18, 0.14],
  ],
  hold_silence: [
    [0.2, 0.24, 0.22, 0.16, 0.18], // calm_focused -> missed momentum opportunity
    [0.26, 0.31, 0.22, 0.2, 0.01], // strained_overloaded -> preserves calm with zero friction
    [0.14, 0.22, 0.14, 0.16, 0.34], // seeking_clarity -> waiting leaves ambiguity
    [0.14, 0.2, 0.2, 0.28, 0.18],
    [0.12, 0.24, 0.12, 0.16, 0.36],
  ],
};

function normalizeDist(values: readonly number[]): number[] {
  const safe = values.map((v) => (Number.isFinite(v) && v > 0 ? v : 0));
  const sum = safe.reduce((a, b) => a + b, 0);
  if (sum <= EPS) {
    return values.map(() => 1 / values.length);
  }
  return safe.map((v) => v / sum);
}

function klDivergence(p: readonly number[], q: readonly number[]): number {
  let total = 0;
  for (let i = 0; i < p.length; i += 1) {
    const pi = Math.max(EPS, p[i] ?? 0);
    const qi = Math.max(EPS, q[i] ?? 0);
    if ((p[i] ?? 0) > EPS) {
      total += pi * Math.log(pi / qi);
    }
  }
  return Math.max(0, total);
}

function shannonEntropy(p: readonly number[]): number {
  let h = 0;
  for (const pi of p) {
    if (pi > EPS) h -= pi * Math.log(pi);
  }
  return Math.max(0, h);
}

function round4(v: number): number {
  return Number(v.toFixed(4));
}

function rankQuestions(
  belief: readonly number[],
  questions: readonly CandidateEpistemicQuestion[]
): { id: string; text: string; infoGainNats: number } | undefined {
  let best: { id: string; text: string; infoGainNats: number } | undefined;
  for (const q of questions.slice(0, 8)) {
    const likYes = LATENT_STATES.map((s) => {
      const w = q.diagnosticWeights[s];
      return Number.isFinite(w) ? Math.max(0.05, Math.min(0.95, w ?? 0.5)) : 0.5;
    });
    const pYes = belief.reduce((acc, b, i) => acc + b * (likYes[i] ?? 0.5), 0);
    const pNo = Math.max(EPS, 1 - pYes);
    const postYes = normalizeDist(belief.map((b, i) => b * (likYes[i] ?? 0.5)));
    const postNo = normalizeDist(belief.map((b, i) => b * (1 - (likYes[i] ?? 0.5))));
    const ig = pYes * klDivergence(postYes, belief) + pNo * klDivergence(postNo, belief);
    if (!best || ig > best.infoGainNats) {
      best = {
        id: q.id.trim().slice(0, 48),
        text: q.text.trim().slice(0, 200),
        infoGainNats: round4(ig),
      };
    }
  }
  return best;
}

/**
 * Evaluates all candidate policies under variational Expected Free Energy G(pi)
 * and selects the unified epistemic/pragmatic optimal move.
 */
export function evaluateActiveInferencePolicy(
  input: ActiveInferenceInput
): ActiveInferenceDecision {
  const belief = normalizeDist(LATENT_STATES.map((s) => input.stateBelief[s] ?? 0));
  const beliefEntropy = round4(shannonEntropy(belief));

  if (input.safetyHold === true) {
    return {
      selectedPolicy: 'hold_silence',
      beliefEntropy,
      safetySuppressed: true,
      policies: [],
      rationale: 'Suppressed by active safety/care hold; holding silence.',
    };
  }

  const prior = normalizeDist(
    OUTCOME_MODALITIES.map((o) => input.preferencePrior?.[o] ?? DEFAULT_FLOURISHING_PRIOR[o])
  );
  const gamma = Math.max(0.5, Math.min(12, input.precisionGamma ?? 4.0));
  const costMult = Math.max(0.2, Math.min(4, input.interruptionCostMultiplier ?? 1.0));

  const rawBreakdown = POLICY_ARMS.map((policy) => {
    const likelihood = LIKELIHOOD_BY_POLICY[policy];
    const qOutcomes = OUTCOME_MODALITIES.map((_, oIdx) =>
      belief.reduce((sum, b, sIdx) => sum + b * (likelihood[sIdx]?.[oIdx] ?? 0), 0)
    );
    const normOutcomes = normalizeDist(qOutcomes);

    // Epistemic value: E_{q(o|pi)} [ KL(q(s|o,pi) || q(s)) ]
    let epistemicValue = 0;
    for (let oIdx = 0; oIdx < OUTCOME_MODALITIES.length; oIdx += 1) {
      const po = normOutcomes[oIdx] ?? 0;
      if (po <= EPS) continue;
      const posterior = normalizeDist(belief.map((b, sIdx) => b * (likelihood[sIdx]?.[oIdx] ?? 0)));
      epistemicValue += po * klDivergence(posterior, belief);
    }

    // Pragmatic risk: KL(q(o|pi) || p*(o))
    const pragmaticRisk = klDivergence(normOutcomes, prior);
    const interactionCost = BASE_INTERACTION_COST[policy] * costMult;
    const expectedFreeEnergy = -epistemicValue + pragmaticRisk + interactionCost;

    return {
      policy,
      expectedFreeEnergy,
      epistemicValue,
      pragmaticRisk,
      interactionCost,
    };
  });

  const minG = Math.min(...rawBreakdown.map((r) => r.expectedFreeEnergy));
  const unnormProbs = rawBreakdown.map((r) => Math.exp(-gamma * (r.expectedFreeEnergy - minG)));
  const probs = normalizeDist(unnormProbs);

  const policies: PolicyEfeBreakdown[] = rawBreakdown
    .map((r, idx) => ({
      policy: r.policy,
      expectedFreeEnergy: round4(r.expectedFreeEnergy),
      epistemicValue: round4(r.epistemicValue),
      pragmaticRisk: round4(r.pragmaticRisk),
      interactionCost: round4(r.interactionCost),
      probability: round4(probs[idx] ?? 0),
    }))
    .sort((a, b) => a.expectedFreeEnergy - b.expectedFreeEnergy);

  const best = policies[0]!;
  const topQuestion =
    input.candidateQuestions && input.candidateQuestions.length > 0
      ? rankQuestions(belief, input.candidateQuestions)
      : undefined;

  return {
    selectedPolicy: best.policy,
    beliefEntropy,
    safetySuppressed: false,
    policies,
    ...(topQuestion ? { topQuestion } : {}),
    rationale: `Selected ${best.policy} (G=${best.expectedFreeEnergy}, epistemic=${best.epistemicValue}, pragmatic=${best.pragmaticRisk}, entropy=${beliefEntropy}).`,
  };
}
