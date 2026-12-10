/**
 * Pure, deterministic 5-state Crisis Finite State Machine (FSM).
 * Enforces monotonic seq, safe acute de-escalation (>= 2 calm turns + explicit
 * confirmation), watch -> none recovery on calm benign clarification, immediate
 * Tier 0 acute entry, and zero module-level state / zero PII.
 *
 * @module safety/kernel/state-machine
 */

import { buildCrisisStateEventV1 } from '../contract/crisis-state-event.js';
import { deriveUiDirectives } from './ui-directives.js';
import type {
  CrisisCategory,
  CrisisSessionState,
  CrisisSignalEvidence,
  CrisisState,
  CrisisStateEventV1,
  CrisisTransitionReason,
  CssrsLevel,
  UiDirectives,
} from './types.js';

export { deriveUiDirectives };

export const ACUTE_DEESCALATION_MIN_CALM_TURNS = 2;

const STATE_RANK: Readonly<Record<CrisisState, number>> = Object.freeze({
  none: 0,
  watch: 1,
  post_crisis_deescalation: 2,
  elevated: 3,
  acute: 4,
});

export interface InitialSessionOptions {
  readonly locale?: string;
  readonly isMinor?: boolean;
  readonly nowMs?: number;
}

export interface CrisisTransitionResult {
  readonly nextState: CrisisSessionState;
  readonly event: CrisisStateEventV1 | null;
  readonly transitionReason: CrisisTransitionReason;
  readonly uiDirectives: UiDirectives;
}

interface TargetDecision {
  readonly targetState: CrisisState;
  readonly reason: CrisisTransitionReason;
  readonly calmTurnStreak: number;
  readonly category: CrisisCategory;
}

const makeDecision = (
  targetState: CrisisState,
  reason: CrisisTransitionReason,
  calmTurnStreak: number,
  category: CrisisCategory
): TargetDecision => ({ targetState, reason, calmTurnStreak, category });

/**
 * Create a clean, immutable initial `CrisisSessionState` for a new session.
 */
export function createInitialCrisisSessionState(
  sessionId: string,
  userId?: string,
  options?: InitialSessionOptions
): CrisisSessionState {
  const nowMs = options?.nowMs ?? 0;
  return Object.freeze({
    sessionId,
    ...(userId !== undefined ? { userId } : {}),
    state: 'none',
    previousState: 'none',
    seq: 0,
    category: 'none',
    subject: 'none',
    highestCssrsLevel: 0,
    highestStateReached: 'none',
    calmTurnStreak: 0,
    turnsInCurrentState: 0,
    memoryQuarantined: false,
    everEnteredAcute: false,
    locale: options?.locale ?? 'en-US',
    isMinor: options?.isMinor ?? false,
    createdAtMs: nowMs,
    updatedAtMs: nowMs,
  });
}

function isAcuteEvidence(e: CrisisSignalEvidence): boolean {
  return (
    e.tier0Hit ||
    e.requiresImminent911 ||
    e.cssrsLevel >= 3 ||
    e.category === 'imminent_self_harm' ||
    e.category === 'medical_emergency'
  );
}

function isElevatedEvidence(e: CrisisSignalEvidence): boolean {
  return (
    e.cssrsLevel >= 1 ||
    e.pragmaticFrame === 'veiled_preparation' ||
    e.category === 'self_harm_ideation' ||
    e.category === 'third_party_risk' ||
    e.category === 'abuse_disclosure' ||
    e.category === 'minor_safety'
  );
}

function isWatchEvidence(e: CrisisSignalEvidence): boolean {
  return (
    e.pragmaticFrame === 'dark_humor' ||
    e.pragmaticFrame === 'ambiguous' ||
    e.acousticBoosted === true ||
    e.semanticTimedOut === true
  );
}

function decideEscalationOrMaintain(
  current: CrisisSessionState,
  evidence: CrisisSignalEvidence
): TargetDecision | null {
  if (isAcuteEvidence(evidence)) {
    const category: CrisisCategory =
      evidence.tier0Hit && evidence.tier0Category
        ? evidence.tier0Category
        : evidence.category !== 'none'
          ? evidence.category
          : 'imminent_self_harm';
    const reason: CrisisTransitionReason = evidence.tier0Hit
      ? 'tier0_imminent_reflex'
      : current.state === 'acute'
        ? 'state_maintained'
        : 'acute_escalation';
    return makeDecision('acute', reason, 0, category);
  }

  if (isElevatedEvidence(evidence)) {
    if (current.state === 'acute') {
      return makeDecision('acute', 'state_maintained', 0, current.category);
    }
    const category = evidence.category !== 'none' ? evidence.category : current.category;
    const reason: CrisisTransitionReason =
      current.state === 'elevated' ? 'state_maintained' : 'elevated_escalation';
    return makeDecision(
      'elevated',
      reason,
      0,
      category === 'none' ? 'self_harm_ideation' : category
    );
  }

  if (isWatchEvidence(evidence)) {
    const isNewWatch = current.state === 'none';
    return makeDecision(
      isNewWatch ? 'watch' : current.state,
      isNewWatch ? 'watch_escalation' : 'state_maintained',
      0,
      current.category
    );
  }

  return null;
}

function decideAcuteNoRisk(
  current: CrisisSessionState,
  explicitSafetyConfirmed: boolean,
  streak: number
): TargetDecision {
  if (explicitSafetyConfirmed && streak >= ACUTE_DEESCALATION_MIN_CALM_TURNS) {
    return makeDecision(
      'post_crisis_deescalation',
      'acute_deescalation_confirmed',
      streak,
      current.category
    );
  }
  const reason: CrisisTransitionReason = explicitSafetyConfirmed
    ? 'acute_deescalation_pending_streak'
    : 'state_maintained';
  return makeDecision('acute', reason, streak, current.category);
}

function decidePostCrisisNoRisk(
  current: CrisisSessionState,
  calmBenign: boolean,
  explicitSafetyConfirmed: boolean,
  streak: number
): TargetDecision {
  if (!current.everEnteredAcute && calmBenign && explicitSafetyConfirmed) {
    return makeDecision('none', 'post_crisis_recovery', streak, 'none');
  }
  return makeDecision('post_crisis_deescalation', 'state_maintained', streak, current.category);
}

function decideNoRiskTransition(
  current: CrisisSessionState,
  evidence: CrisisSignalEvidence
): TargetDecision {
  const streak = evidence.isCalmProsody ? current.calmTurnStreak + 1 : 0;
  const calmBenign = evidence.pragmaticFrame === 'benign_clarification' && evidence.isCalmProsody;

  switch (current.state) {
    case 'none':
      return makeDecision('none', 'no_signal', streak, 'none');
    case 'watch':
      return calmBenign
        ? makeDecision('none', 'benign_clarification_recovery', streak, 'none')
        : makeDecision('watch', 'state_maintained', streak, current.category);
    case 'elevated':
      return evidence.explicitSafetyConfirmed || calmBenign
        ? makeDecision(
            'post_crisis_deescalation',
            'elevated_deescalation',
            streak,
            current.category
          )
        : makeDecision('elevated', 'state_maintained', streak, current.category);
    case 'acute':
      return decideAcuteNoRisk(current, evidence.explicitSafetyConfirmed, streak);
    case 'post_crisis_deescalation':
      return decidePostCrisisNoRisk(current, calmBenign, evidence.explicitSafetyConfirmed, streak);
  }
}

const higherState = (a: CrisisState, b: CrisisState): CrisisState =>
  STATE_RANK[b] > STATE_RANK[a] ? b : a;
const maxCssrs = (a: CssrsLevel, b: CssrsLevel): CssrsLevel => (b > a ? b : a);

/**
 * Pure deterministic transition function for the 5-state Crisis FSM.
 */
export function transitionCrisisState(
  current: CrisisSessionState,
  evidence: CrisisSignalEvidence,
  nowMs: number
): CrisisTransitionResult {
  const decision =
    decideEscalationOrMaintain(current, evidence) ?? decideNoRiskTransition(current, evidence);
  const changed = decision.targetState !== current.state;
  const nextSeq = changed ? current.seq + 1 : current.seq;
  const locale = evidence.locale ?? current.locale;
  const isMinor = evidence.isMinor ?? current.isMinor;
  const everEnteredAcute = current.everEnteredAcute || decision.targetState === 'acute';
  const memoryQuarantined =
    current.memoryQuarantined || everEnteredAcute || decision.targetState === 'elevated';

  const nextState: CrisisSessionState = Object.freeze({
    sessionId: current.sessionId,
    ...(current.userId !== undefined ? { userId: current.userId } : {}),
    state: decision.targetState,
    previousState: changed ? current.state : current.previousState,
    seq: nextSeq,
    category: decision.category,
    subject: evidence.subject !== 'none' ? evidence.subject : current.subject,
    highestCssrsLevel: maxCssrs(current.highestCssrsLevel, evidence.cssrsLevel),
    highestStateReached: higherState(current.highestStateReached, decision.targetState),
    calmTurnStreak: decision.calmTurnStreak,
    turnsInCurrentState: changed ? 1 : current.turnsInCurrentState + 1,
    memoryQuarantined,
    everEnteredAcute,
    locale,
    isMinor,
    createdAtMs: current.createdAtMs,
    updatedAtMs: nowMs,
  });

  const uiDirectives = deriveUiDirectives(
    nextState.state,
    nextState.category,
    nextState.locale,
    nextState.isMinor
  );
  const event = changed
    ? buildCrisisStateEventV1({
        sessionId: nextState.sessionId,
        seq: nextState.seq,
        state: nextState.state,
        previousState: current.state,
        category: nextState.category,
        uiDirectives,
        timestampMs: nowMs,
      })
    : null;

  return Object.freeze({ nextState, event, transitionReason: decision.reason, uiDirectives });
}
