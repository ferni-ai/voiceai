/**
 * Non-intrusive 2-question voice wellbeing & offline social-vitality micro-assessment scheduler.
 * Uses a pure structural readiness snapshot (zero safety-lane imports) and fails closed on
 * flag-off, minor-care hold, missing consent, active safety/distress, low receptivity, or cooldown.
 */
import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import type { OutcomeHorizonDays } from './life-outcome-ledger.js';

const log = createLogger({ module: 'outcome-micro-checkin' });
export const DEFAULT_CHECKIN_COOLDOWN_DAYS = 14;
export const MIN_CHECKIN_COOLDOWN_DAYS = 14;
export const DEFAULT_MIN_TURNS_BEFORE_PROMPT = 2;
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const NEUTRAL_BASELINE = 3.0;

export type ReceptivityLevel = 'high' | 'medium' | 'low';

export interface CheckinReadinessSnapshot {
  readonly state: string;
  readonly distressed: boolean;
  readonly receptivity: ReceptivityLevel;
  readonly minorHeld: boolean;
  readonly consented: boolean;
}

export interface MicroCheckinQuestion {
  readonly id: 'wellbeing' | 'social_vitality';
  readonly dimension: 'wellbeingScore' | 'socialVitalityScore';
  readonly scaleMin: 1;
  readonly scaleMax: 5;
  readonly prompt: string;
}

export const MICRO_CHECKIN_QUESTIONS: readonly MicroCheckinQuestion[] = [
  {
    id: 'wellbeing',
    dimension: 'wellbeingScore',
    scaleMin: 1,
    scaleMax: 5,
    prompt:
      "Quick check-in if you're up for it: on a one-to-five scale, how steady and grounded has your week felt overall?",
  },
  {
    id: 'social_vitality',
    dimension: 'socialVitalityScore',
    scaleMin: 1,
    scaleMax: 5,
    prompt: 'And one-to-five, how connected have you felt to the people in your real life lately?',
  },
] as const;

export interface MicroCheckinScheduleInput {
  readonly readiness: CheckinReadinessSnapshot;
  readonly nowMs: number;
  readonly lastCheckinAtMs: number | null;
  readonly lastCallHadCheckin: boolean;
  readonly turnsInCurrentCall: number;
  readonly cooldownDays?: number;
  readonly minTurnsBeforePrompt?: number;
  readonly env?: Env;
}

export type MicroCheckinSuppressReason =
  | 'flag_off'
  | 'minor_care_hold'
  | 'unconsented'
  | 'safety_state_active'
  | 'distress_active'
  | 'low_receptivity'
  | 'invalid_timestamp'
  | 'back_to_back_call'
  | 'cooldown_active'
  | 'too_early_in_call';

export type MicroCheckinDecision =
  | {
      readonly shouldPrompt: true;
      readonly reason: 'eligible';
      readonly questions: readonly MicroCheckinQuestion[];
      readonly nextEligibleAtMs: number;
    }
  | {
      readonly shouldPrompt: false;
      readonly reason: MicroCheckinSuppressReason;
      readonly questions: readonly [];
      readonly nextEligibleAtMs: number | null;
    };

function suppress(
  reason: MicroCheckinSuppressReason,
  nextEligibleAtMs: number | null = null
): MicroCheckinDecision {
  log.info({ action: 'checkin_suppressed', reason }, 'Micro check-in suppressed');
  return { shouldPrompt: false, reason, questions: [], nextEligibleAtMs };
}

function readinessBlockReason(r: CheckinReadinessSnapshot): MicroCheckinSuppressReason | null {
  if (r.minorHeld === true) return 'minor_care_hold';
  if (r.consented !== true) return 'unconsented';
  if (r.state !== 'none') return 'safety_state_active';
  if (r.distressed === true) return 'distress_active';
  if (r.receptivity === 'low') return 'low_receptivity';
  return null;
}

function hasValidTimestamps(nowMs: number, lastAtMs: number | null): boolean {
  if (!Number.isFinite(nowMs) || nowMs < 0) return false;
  return lastAtMs === null || (Number.isFinite(lastAtMs) && lastAtMs >= 0);
}

function resolveCooldownMs(cooldownDays?: number): number {
  const req = cooldownDays ?? DEFAULT_CHECKIN_COOLDOWN_DAYS;
  const days = Number.isFinite(req)
    ? Math.max(MIN_CHECKIN_COOLDOWN_DAYS, req)
    : DEFAULT_CHECKIN_COOLDOWN_DAYS;
  return days * MS_PER_DAY;
}

/** Evaluates whether to schedule the 2-question voice wellbeing & social-vitality check-in. */
export function evaluateMicroCheckinSchedule(
  input: MicroCheckinScheduleInput
): MicroCheckinDecision {
  if (!flagOn('LIFE_OUTCOME_LEDGER', input.env ?? process.env)) return suppress('flag_off');
  const blocked = readinessBlockReason(input.readiness);
  if (blocked) return suppress(blocked);
  if (!hasValidTimestamps(input.nowMs, input.lastCheckinAtMs)) return suppress('invalid_timestamp');
  if (input.lastCallHadCheckin === true) return suppress('back_to_back_call');

  const cooldownMs = resolveCooldownMs(input.cooldownDays);
  if (input.lastCheckinAtMs !== null && input.nowMs - input.lastCheckinAtMs < cooldownMs) {
    return suppress('cooldown_active', input.lastCheckinAtMs + cooldownMs);
  }
  const rawMin = input.minTurnsBeforePrompt ?? DEFAULT_MIN_TURNS_BEFORE_PROMPT;
  const minTurns = Number.isFinite(rawMin) ? Math.max(0, rawMin) : 2;
  if (!Number.isFinite(input.turnsInCurrentCall) || input.turnsInCurrentCall < minTurns) {
    return suppress('too_early_in_call');
  }
  log.info(
    {
      action: 'checkin_scheduled',
      questionCount: MICRO_CHECKIN_QUESTIONS.length,
      receptivity: input.readiness.receptivity,
    },
    'Micro check-in scheduled'
  );
  return {
    shouldPrompt: true,
    reason: 'eligible',
    questions: MICRO_CHECKIN_QUESTIONS,
    nextEligibleAtMs: input.nowMs + cooldownMs,
  };
}

export interface MicroCheckinResponseInput {
  readonly wellbeingScore: number;
  readonly socialVitalityScore: number;
  readonly priorCompositeBaseline?: number;
  readonly horizonDays?: OutcomeHorizonDays;
  readonly recordedAt: string;
}

export interface ScoredMicroCheckin {
  readonly wellbeingScore: number;
  readonly socialVitalityScore: number;
  readonly baselineValue: number;
  readonly currentValue: number;
  readonly delta: number;
  readonly horizonDays: OutcomeHorizonDays;
  readonly recordedAt: string;
}

export type ScoreMicroCheckinResult =
  | { readonly ok: true; readonly scored: ScoredMicroCheckin }
  | { readonly ok: false; readonly reason: 'invalid_score' | 'invalid_baseline' };

const inScale = (v: number): boolean => Number.isFinite(v) && v >= 1 && v <= 5;

/** Converts validated 1-5 wellbeing and offline social-vitality ratings into a ledger delta. */
export function scoreMicroCheckinResponse(
  input: MicroCheckinResponseInput
): ScoreMicroCheckinResult {
  const { wellbeingScore, socialVitalityScore } = input;
  if (!inScale(wellbeingScore) || !inScale(socialVitalityScore)) {
    return { ok: false, reason: 'invalid_score' };
  }
  const baseline = input.priorCompositeBaseline ?? NEUTRAL_BASELINE;
  if (!inScale(baseline)) return { ok: false, reason: 'invalid_baseline' };
  const currentValue = Math.round(((wellbeingScore + socialVitalityScore) / 2) * 1000) / 1000;
  return {
    ok: true,
    scored: {
      wellbeingScore,
      socialVitalityScore,
      baselineValue: baseline,
      currentValue,
      delta: Math.round((currentValue - baseline) * 1000) / 1000,
      horizonDays: input.horizonDays ?? 30,
      recordedAt: input.recordedAt,
    },
  };
}
