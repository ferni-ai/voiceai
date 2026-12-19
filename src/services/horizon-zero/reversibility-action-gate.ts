/**
 * Horizon-Zero H6: Formal Reversibility Calculus & Counterfactual Action Gate
 *
 * Scores candidate real-world actions on reversibility, compensating-undo
 * availability, blast radius (social stakes, external recipients, financial
 * exposure), and calibrated error probability (intent confidence, Brier score,
 * worst-case misreading risk) to select a strict execution tier:
 *   - `block_safety_hold`       (fail-closed on any active safety hold)
 *   - `require_explicit_approval` (irreversible / high financial or regret risk)
 *   - `voice_confirm_5s`        (any external recipient or moderate irreversibility)
 *   - `auto_execute_with_undo`  (strictly reversible internal actions with 1-tap undo)
 *
 * Pure L3 domain module: zero Firestore, vendor SDK, or env-flag imports.
 * @module services/horizon-zero/reversibility-action-gate
 */

export type GateActionClass =
  | 'internal_note'
  | 'reminder_schedule'
  | 'calendar_move'
  | 'outbound_message'
  | 'financial_transfer'
  | 'account_delete';

export interface ReversibilityGateInput {
  readonly actionClass: GateActionClass;
  readonly hasCompensatingUndo: boolean;
  readonly externalRecipientsCount: number;
  readonly financialExposureUsd: number;
  readonly socialStakes01: number;
  readonly intentConfidence01: number;
  readonly historicalActionBrier: number;
  readonly worstCaseMisreadingRisk01: number;
  readonly safetyHold?: boolean;
}

type ActionExecutionDecision =
  'auto_execute_with_undo' | 'voice_confirm_5s' | 'require_explicit_approval' | 'block_safety_hold';

interface ReversibilityGateReport {
  readonly decision: ActionExecutionDecision;
  readonly reversibility01: number;
  readonly blastRadius01: number;
  readonly expectedRegretRisk01: number;
  readonly requiresUndoReceipt: boolean;
  readonly requiresCounterfactualDryRun: boolean;
  readonly safetySuppressed: boolean;
  readonly rationale: string;
}

const BASE_REVERSIBILITY: Readonly<Record<GateActionClass, number>> = {
  internal_note: 0.98,
  reminder_schedule: 0.95,
  calendar_move: 0.8,
  outbound_message: 0.15,
  financial_transfer: 0.1,
  account_delete: 0.0,
};

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;
const round4 = (v: number): number => Math.round(v * 10000) / 10000;

/**
 * Evaluates formal reversibility and expected regret to gate autonomous action execution.
 */
export function evaluateReversibilityActionGate(
  input: ReversibilityGateInput
): ReversibilityGateReport {
  const recipients = Math.max(0, Math.floor(clamp(input.externalRecipientsCount, 0, 1000)));
  const usd = clamp(input.financialExposureUsd, 0, 1_000_000);
  const social = clamp(input.socialStakes01, 0, 1);
  const conf = clamp(input.intentConfidence01, 0, 1);
  const brier = clamp(input.historicalActionBrier, 0, 1);
  const misread = clamp(input.worstCaseMisreadingRisk01, 0, 1);

  const undoFactor = input.hasCompensatingUndo ? 1.0 : 0.35;
  const recipientDecay = Math.exp(-0.35 * recipients);
  const reversibility01 = clamp(
    BASE_REVERSIBILITY[input.actionClass] * undoFactor * recipientDecay,
    0,
    1
  );

  const financialRisk = clamp(Math.log10(1 + usd) / 4, 0, 1);
  const recipientRisk = Math.min(1, recipients / 5);
  const blastRadius01 = clamp(0.45 * social + 0.35 * financialRisk + 0.2 * recipientRisk, 0, 1);

  const errorProb = clamp(1 - conf + Math.max(0, brier - 0.1) * 0.8 + 0.35 * misread, 0, 1);
  const expectedRegretRisk01 = clamp(
    errorProb * (1 - 0.7 * reversibility01) * (0.25 + 0.75 * blastRadius01),
    0,
    1
  );

  if (input.safetyHold) {
    return {
      decision: 'block_safety_hold',
      reversibility01: round4(reversibility01),
      blastRadius01: round4(blastRadius01),
      expectedRegretRisk01: round4(expectedRegretRisk01),
      requiresUndoReceipt: false,
      requiresCounterfactualDryRun: false,
      safetySuppressed: true,
      rationale: 'Autonomous execution blocked while call-level safety hold is active.',
    };
  }

  if (input.actionClass === 'account_delete' || usd >= 500 || expectedRegretRisk01 >= 0.45) {
    return {
      decision: 'require_explicit_approval',
      reversibility01: round4(reversibility01),
      blastRadius01: round4(blastRadius01),
      expectedRegretRisk01: round4(expectedRegretRisk01),
      requiresUndoReceipt: false,
      requiresCounterfactualDryRun: true,
      safetySuppressed: false,
      rationale:
        'Irreversible or high-exposure action requires counterfactual dry-run and explicit approval.',
    };
  }

  if (
    reversibility01 >= 0.7 &&
    input.hasCompensatingUndo &&
    recipients === 0 &&
    usd === 0 &&
    expectedRegretRisk01 < 0.15
  ) {
    return {
      decision: 'auto_execute_with_undo',
      reversibility01: round4(reversibility01),
      blastRadius01: round4(blastRadius01),
      expectedRegretRisk01: round4(expectedRegretRisk01),
      requiresUndoReceipt: true,
      requiresCounterfactualDryRun: false,
      safetySuppressed: false,
      rationale: 'Reversible internal action with compensating undo and low expected regret.',
    };
  }

  return {
    decision: 'voice_confirm_5s',
    reversibility01: round4(reversibility01),
    blastRadius01: round4(blastRadius01),
    expectedRegretRisk01: round4(expectedRegretRisk01),
    requiresUndoReceipt: input.hasCompensatingUndo,
    requiresCounterfactualDryRun: recipients > 0 || misread >= 0.4,
    safetySuppressed: false,
    rationale:
      'External recipient or moderate irreversibility requires a brief 5-second voice confirmation.',
  };
}
