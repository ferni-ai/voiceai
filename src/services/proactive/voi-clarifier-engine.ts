/**
 * Attention-Budgeted Proactivity & Value-of-Information (VoI) Clarifier Engine.
 *
 * Pure L2/L3 policy engine that decides whether Ferni should act autonomously,
 * ask a single concise clarifying question, defer to a low-friction digest, or
 * stay silent — balancing expected Value of Information against caller attention
 * scarcity, focus state, and action reversibility.
 *
 * Zero vendor SDKs, zero PII logging, deterministic under injected policy.
 *
 * @module services/proactive/voi-clarifier-engine
 */

export interface AttentionBudgetState {
  /** Normalized remaining attention budget in [0, 1]. */
  readonly remainingBudget: number;
  /** Number of proactive interruptions already spent in the current window. */
  readonly recentInterruptionsInWindow: number;
  /** Caller cognitive load estimate in [0, 1] (0 = relaxed, 1 = overloaded). */
  readonly cognitiveLoad: number;
  /** True during user quiet hours or do-not-disturb windows. */
  readonly quietHours: boolean;
  /** True when calendar/context indicates deep focus or an active meeting. */
  readonly inDeepFocus: boolean;
}

export interface ProposedActionCandidate {
  readonly actionId: string;
  readonly summary: string;
  /** Epistemic uncertainty entropy in [0, 1] (0 = certain, 1 = maximal ambiguity). */
  readonly uncertaintyEntropy: number;
  /** Downside severity if the wrong branch is taken, in [0, 1]. */
  readonly consequenceSeverity: number;
  /** Degree to which the action can be cleanly undone, in [0, 1] (1 = fully reversible). */
  readonly reversibility: number;
  /** True if the action can wait for a batched summary without losing value. */
  readonly deferrable: boolean;
  /** Optional pre-authored single-turn clarifier prompt. */
  readonly clarifyingQuestion?: string;
  /** Candidate disambiguation choices offered in a 1-turn clarifier. */
  readonly clarifierOptions?: readonly string[];
}

export interface VoiClarifierPolicy {
  readonly autoActMaxUncertainty: number;
  readonly autoActMinReversibility: number;
  readonly autoActMaxSeverity: number;
  readonly interruptionDecayPerAsk: number;
  readonly baseInterruptionCost: number;
  readonly quietHoursPenalty: number;
  readonly deepFocusPenalty: number;
  readonly minBudgetToInterrupt: number;
  readonly urgentOverrideSeverity: number;
  readonly clarifyMinNetVoi: number;
  readonly suppressBelowVoi: number;
  readonly clarifierBudgetDebit: number;
  readonly maxClarifierOptions: number;
}

type VoiDecisionKind =
  'act_autonomously' | 'ask_single_clarifier' | 'defer_to_digest' | 'suppress_silent';

interface VoiClarifierDecision {
  readonly actionId: string;
  readonly decision: VoiDecisionKind;
  readonly reasonCode:
    | 'LOW_RISK_REVERSIBLE_AUTONOMY'
    | 'HIGH_VOI_SINGLE_CLARIFIER'
    | 'ATTENTION_BUDGET_DEPLETED_DEFER'
    | 'ATTENTION_BUDGET_DEPLETED_SUPPRESS'
    | 'NEGATIVE_NET_VOI_DEFER'
    | 'LOW_VOI_SUPPRESS';
  readonly expectedValueOfInformation: number;
  readonly interruptionCost: number;
  readonly netValueOfInformation: number;
  readonly effectiveBudgetBefore: number;
  readonly budgetDebit: number;
  readonly effectiveBudgetAfter: number;
  readonly clarifierPrompt: string | null;
  readonly clarifierOptions: readonly string[];
}

export const DEFAULT_VOI_CLARIFIER_POLICY: VoiClarifierPolicy = {
  autoActMaxUncertainty: 0.25,
  autoActMinReversibility: 0.8,
  autoActMaxSeverity: 0.35,
  interruptionDecayPerAsk: 0.12,
  baseInterruptionCost: 0.12,
  quietHoursPenalty: 2.5,
  deepFocusPenalty: 1.8,
  minBudgetToInterrupt: 0.2,
  urgentOverrideSeverity: 0.85,
  clarifyMinNetVoi: 0.05,
  suppressBelowVoi: 0.15,
  clarifierBudgetDebit: 0.15,
  maxClarifierOptions: 3,
};

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function computeEffectiveBudget(budget: AttentionBudgetState, policy: VoiClarifierPolicy): number {
  const decayed =
    clamp01(budget.remainingBudget) -
    Math.max(0, budget.recentInterruptionsInWindow) * policy.interruptionDecayPerAsk;
  return clamp01(decayed);
}

function computeInterruptionCost(
  budget: AttentionBudgetState,
  effectiveBudget: number,
  policy: VoiClarifierPolicy
): number {
  const focusMultiplier = budget.quietHours
    ? policy.quietHoursPenalty
    : budget.inDeepFocus
      ? policy.deepFocusPenalty
      : 1.0;
  const loadMultiplier = 1 + clamp01(budget.cognitiveLoad) * 0.75;
  const scarcityDenominator = Math.max(effectiveBudget, 0.08);
  return round4(
    (policy.baseInterruptionCost * focusMultiplier * loadMultiplier) / scarcityDenominator
  );
}

function buildClarifierPrompt(
  candidate: ProposedActionCandidate,
  options: readonly string[]
): string {
  const explicit = candidate.clarifyingQuestion?.trim();
  if (explicit) return explicit;
  if (options.length > 0) {
    return `Before I ${candidate.summary}, which option should I use: ${options.join(', ')}?`;
  }
  return `Before I ${candidate.summary}, could you confirm how you want me to proceed?`;
}

function canActAutonomously(
  uncertainty: number,
  severity: number,
  reversibility: number,
  policy: VoiClarifierPolicy
): boolean {
  return (
    uncertainty <= policy.autoActMaxUncertainty &&
    reversibility >= policy.autoActMinReversibility &&
    severity <= policy.autoActMaxSeverity
  );
}

/**
 * Evaluates a proposed proactive action against the caller's live attention
 * budget and returns a deterministic decision plus full VoI math breakdown.
 */
export function evaluateVoiClarifier(
  candidate: ProposedActionCandidate,
  budget: AttentionBudgetState,
  policy: VoiClarifierPolicy = DEFAULT_VOI_CLARIFIER_POLICY
): VoiClarifierDecision {
  const uncertainty = clamp01(candidate.uncertaintyEntropy);
  const severity = clamp01(candidate.consequenceSeverity);
  const reversibility = clamp01(candidate.reversibility);

  const effectiveBudgetBefore = round4(computeEffectiveBudget(budget, policy));
  const expectedVoi = round4(clamp01(uncertainty * severity * (1 - reversibility)));
  const interruptionCost = computeInterruptionCost(budget, effectiveBudgetBefore, policy);
  const netVoi = round4(expectedVoi - interruptionCost);

  if (canActAutonomously(uncertainty, severity, reversibility, policy)) {
    return {
      actionId: candidate.actionId,
      decision: 'act_autonomously',
      reasonCode: 'LOW_RISK_REVERSIBLE_AUTONOMY',
      expectedValueOfInformation: expectedVoi,
      interruptionCost,
      netValueOfInformation: netVoi,
      effectiveBudgetBefore,
      budgetDebit: 0,
      effectiveBudgetAfter: effectiveBudgetBefore,
      clarifierPrompt: null,
      clarifierOptions: [],
    };
  }

  const budgetDepleted =
    effectiveBudgetBefore < policy.minBudgetToInterrupt && severity < policy.urgentOverrideSeverity;

  if (budgetDepleted) {
    return {
      actionId: candidate.actionId,
      decision: candidate.deferrable ? 'defer_to_digest' : 'suppress_silent',
      reasonCode: candidate.deferrable
        ? 'ATTENTION_BUDGET_DEPLETED_DEFER'
        : 'ATTENTION_BUDGET_DEPLETED_SUPPRESS',
      expectedValueOfInformation: expectedVoi,
      interruptionCost,
      netValueOfInformation: netVoi,
      effectiveBudgetBefore,
      budgetDebit: 0,
      effectiveBudgetAfter: effectiveBudgetBefore,
      clarifierPrompt: null,
      clarifierOptions: [],
    };
  }

  if (netVoi >= policy.clarifyMinNetVoi || severity >= policy.urgentOverrideSeverity) {
    const options = (candidate.clarifierOptions ?? []).slice(0, policy.maxClarifierOptions);
    const debit = round4(Math.min(effectiveBudgetBefore, policy.clarifierBudgetDebit));
    return {
      actionId: candidate.actionId,
      decision: 'ask_single_clarifier',
      reasonCode: 'HIGH_VOI_SINGLE_CLARIFIER',
      expectedValueOfInformation: expectedVoi,
      interruptionCost,
      netValueOfInformation: netVoi,
      effectiveBudgetBefore,
      budgetDebit: debit,
      effectiveBudgetAfter: round4(clamp01(effectiveBudgetBefore - debit)),
      clarifierPrompt: buildClarifierPrompt(candidate, options),
      clarifierOptions: options,
    };
  }

  const shouldSuppress = !candidate.deferrable || expectedVoi < policy.suppressBelowVoi;
  return {
    actionId: candidate.actionId,
    decision: shouldSuppress ? 'suppress_silent' : 'defer_to_digest',
    reasonCode: shouldSuppress ? 'LOW_VOI_SUPPRESS' : 'NEGATIVE_NET_VOI_DEFER',
    expectedValueOfInformation: expectedVoi,
    interruptionCost,
    netValueOfInformation: netVoi,
    effectiveBudgetBefore,
    budgetDebit: 0,
    effectiveBudgetAfter: effectiveBudgetBefore,
    clarifierPrompt: null,
    clarifierOptions: [],
  };
}
