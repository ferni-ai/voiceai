/**
 * Pure coaching guidance hint selection table for `coaching-state-tracker.ts`.
 *
 * Maps live CST state + pure safety signals to concise, structured director/style hints
 * with fail-closed crisis/minor suppression (`hold_off` / `let_them_lead`).
 *
 * @module intelligence/reasoning/coaching-hints
 */

import type { ReasoningSafetyContext } from './types.js';

export type CoachingGuidanceHintCode =
  | 'hold_off'
  | 'let_them_lead'
  | 'reflect_back'
  | 'gentle_probe'
  | 'change_angle'
  | 'affirm_momentum';

export interface CoachingGuidanceHint {
  readonly code: CoachingGuidanceHintCode;
  readonly kind: 'director' | 'style';
  readonly noteText: string;
  readonly axes?: Readonly<Record<string, 1 | -1>>;
  readonly suppressDriftConfrontation: boolean;
  readonly suppressCuriosity: boolean;
  readonly reason: string;
}

export interface CoachingHintInputs {
  readonly distressLevel: number;
  readonly resistance: number;
  readonly voiceTextMismatch: number;
  readonly repeatedStrategyCount: number;
  readonly momentum: number;
  readonly hedging: number;
  readonly receptivity: number;
  readonly safetySuppressed: boolean;
}

const NO_QUESTIONS: Readonly<Record<string, 1 | -1>> = { 'ask-a-question': -1 };

const HINT_SPECS: Readonly<
  Record<
    CoachingGuidanceHintCode,
    Omit<CoachingGuidanceHint, 'code' | 'reason' | 'kind'> & {
      readonly defaultKind: 'director' | 'style';
    }
  >
> = {
  hold_off: {
    defaultKind: 'director',
    noteText: 'Hold off on coaching or questions right now; keep it gentle and let them lead.',
    axes: NO_QUESTIONS,
    suppressDriftConfrontation: true,
    suppressCuriosity: true,
  },
  let_them_lead: {
    defaultKind: 'director',
    noteText:
      'Drop any push or extra questions; stay with what they want to share and let them lead.',
    axes: NO_QUESTIONS,
    suppressDriftConfrontation: true,
    suppressCuriosity: true,
  },
  reflect_back: {
    defaultKind: 'director',
    noteText:
      'Their tone sounded heavier than the words; reflect warmly without calling out their tone or pushing.',
    suppressDriftConfrontation: true,
    suppressCuriosity: true,
  },
  change_angle: {
    defaultKind: 'director',
    noteText:
      'Do not repeat the same suggestion again; try a fresh angle or ask what feels doable.',
    suppressDriftConfrontation: false,
    suppressCuriosity: false,
  },
  gentle_probe: {
    defaultKind: 'style',
    noteText:
      'They sounded tentative; offer one light, low-pressure opening if they want to unpack it.',
    suppressDriftConfrontation: false,
    suppressCuriosity: false,
  },
  affirm_momentum: {
    defaultKind: 'style',
    noteText: 'They have real momentum here; keep it brief and back their own next step.',
    suppressDriftConfrontation: false,
    suppressCuriosity: false,
  },
};

function makeHint(code: CoachingGuidanceHintCode, reason: string): CoachingGuidanceHint {
  const { defaultKind, ...rest } = HINT_SPECS[code];
  return { code, kind: defaultKind, ...rest, reason };
}

/** Selects the highest-priority coaching hint with fail-closed crisis/minor suppression. */
export function selectCoachingHint(
  state: CoachingHintInputs,
  safety?: ReasoningSafetyContext
): CoachingGuidanceHint {
  if (safety?.crisisActive || safety?.minorHoldActive || state.safetySuppressed) {
    return makeHint('hold_off', safety?.crisisActive ? 'crisis_hold' : 'minor_or_safety_hold');
  }
  const distress = Math.max(state.distressLevel, safety?.distressLevel ?? 0);
  if (distress >= 0.7 || state.resistance >= 0.65) {
    return makeHint('let_them_lead', distress >= 0.7 ? 'high_distress' : 'high_resistance');
  }
  if (state.voiceTextMismatch >= 0.6) return makeHint('reflect_back', 'voice_text_mismatch');
  if (state.repeatedStrategyCount >= 1 || state.momentum <= -0.35) {
    return makeHint('change_angle', 'loop_or_stall');
  }
  if (state.hedging >= 0.55 && state.receptivity >= 0.45) {
    return makeHint('gentle_probe', 'elevated_hedging');
  }
  if (state.momentum >= 0.5 && state.receptivity >= 0.6) {
    return makeHint('affirm_momentum', 'positive_momentum');
  }
  return {
    code: 'let_them_lead',
    kind: 'style',
    noteText: 'Stay curious and unhurried; follow their lead.',
    suppressDriftConfrontation: false,
    suppressCuriosity: false,
    reason: 'steady_state',
  };
}
