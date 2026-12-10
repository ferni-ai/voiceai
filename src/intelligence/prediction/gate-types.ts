/**
 * Pure domain types for the unified fail-closed `ProactiveDispatchGate`.
 *
 * @module intelligence/prediction/gate-types
 */

import type { PlattParameters, PredictionSensitivityTier } from './types.js';

export type ProactiveChannel = 'pondering' | 'commitment-push' | 'outreach-jobs' | 'cue-waker';

export type DispatchDecisionKind = 'allow' | 'defer' | 'suppress';

export type DispatchReasonCode =
  | 'allowed'
  | 'crisis_active'
  | 'minor_care_hold'
  | 'let_them_lead'
  | 'user_opted_out'
  | 'forgotten_source'
  | 'focus_hold'
  | 'quiet_hours_circadian'
  | 'daily_cap_reached'
  | 'weekly_cap_reached'
  | 'backoff_active'
  | 'low_calibrated_confidence';

export interface ReachWindow {
  /** Local start hour (0..23), inclusive. */
  readonly startHour: number;
  /** Local end hour (1..24), exclusive. */
  readonly endHour: number;
  /** Optional local days of week (0 = Sunday .. 6 = Saturday). Defaults to every day. */
  readonly daysOfWeek?: readonly number[];
}

export interface ProactiveBudgetState {
  readonly sentToday: number;
  readonly sentThisWeek: number;
  readonly consecutiveDismissals: number;
  readonly lastOutreachAt?: string | null;
  readonly dailyCap?: number;
  readonly weeklyCap?: number;
  readonly baseCooldownMs?: number;
  readonly maxCooldownMs?: number;
}

export interface ProactiveDispatchRequest {
  readonly channel: ProactiveChannel;
  readonly nowIso: string;
  readonly timeZone?: string;
  readonly crisisActive?: boolean;
  readonly minorHold?: boolean;
  readonly sensitivity?: PredictionSensitivityTier;
  readonly letThemLead?: boolean;
  readonly userOptedOut?: boolean;
  readonly hasForgottenSource?: boolean;
  readonly focusHold?: boolean;
  readonly reachWindows?: readonly ReachWindow[];
  readonly budget?: ProactiveBudgetState;
  readonly rawConfidence?: number;
  readonly platt?: PlattParameters;
  readonly minCalibratedConfidence?: number;
  readonly predictionId?: string;
}

export interface ProactiveDispatchDecision {
  readonly decision: DispatchDecisionKind;
  readonly reason: DispatchReasonCode;
  readonly channel: ProactiveChannel;
  readonly deferUntil?: string;
  readonly calibratedConfidence?: number;
  readonly backoffMs?: number;
}
