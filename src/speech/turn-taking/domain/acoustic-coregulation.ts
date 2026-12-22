/**
 * Pure L3:expression acoustic-prosodic co-regulation & dynamic turn-taking
 * patience domain (`ACOUSTIC_COREGULATION_V1`).
 *
 * Implements two human conversational mechanics relative to the caller's own
 * baseline:
 * 1. Entrain -> gently down-regulate: on turn 1 of a rushed / elevated-arousal
 *    stretch, meet the caller's tempo within ~3% so the voice never feels
 *    artificially slow; across turns 2-4 step target speed down ~2.5%/turn
 *    (clamped to [0.88, 1.06]) and widen clause pauses (+40..+140 ms).
 * 2. Affect-aware turn patience: hold 1800-2400 ms of comfortable quiet when
 *    low energy / falling pitch / trailing breath signal reflective searching,
 *    while snapping back to 350-450 ms on crisp banter or logistics.
 * 3. Immediate bypass (`urgent: true`): zero added wait and neutral pacing.
 *
 * Zero I/O, zero flag reads, zero `any`.
 *
 * @module speech/turn-taking/domain/acoustic-coregulation
 */

export interface AcousticCoregulationInput {
  readonly baselineWpm?: number;
  readonly currentWpm?: number;
  /** Signed arousal shift vs personal baseline (>0 rushed/elevated, <0 low/fatigued). */
  readonly arousalDelta?: number;
  readonly pitchSlopeHzPerS?: number;
  readonly energyTrendDb?: number;
  readonly hasTrailingBreath?: boolean;
  readonly trailingFiller?: boolean;
  /** 1-based turn index inside the current elevated-arousal stretch. */
  readonly turnIndex?: number;
  /** Urgent / safety-critical turn: zero added patience and neutral pacing. */
  readonly urgent?: boolean;
}

type CoregulationPhase =
  'neutral' | 'entrain' | 'down_regulate' | 'reflective_hold' | 'urgent_bypass';

export interface AcousticCoregulationPlan {
  readonly phase: CoregulationPhase;
  readonly targetSpeedRatio: number;
  readonly clausePauseDeltaMs: number;
  readonly endpointPatienceMs: number;
}

const DEFAULT_BASELINE_WPM = 145;
const MIN_SPEED_RATIO = 0.88;
const MAX_SPEED_RATIO = 1.06;
const MAX_CLAUSE_PAUSE_DELTA_MS = 140;

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/**
 * Computes baseline-relative TTS pacing targets and affect-aware endpointing
 * patience for the current turn.
 */
export function computeAcousticCoregulation(
  input: AcousticCoregulationInput
): AcousticCoregulationPlan {
  if (input.urgent === true) {
    return {
      phase: 'urgent_bypass',
      targetSpeedRatio: 1,
      clausePauseDeltaMs: 0,
      endpointPatienceMs: 0,
    };
  }

  const baselineWpm =
    input.baselineWpm !== undefined && input.baselineWpm > 40
      ? input.baselineWpm
      : DEFAULT_BASELINE_WPM;
  const currentWpm =
    input.currentWpm !== undefined && input.currentWpm > 20 ? input.currentWpm : baselineWpm;
  const tempoRatio = currentWpm / baselineWpm;
  const arousal = input.arousalDelta ?? 0;
  const turn = Math.max(1, Math.floor(input.turnIndex ?? 1));

  // Reflective / searching cues: low energy or falling vocal energy paired with hesitation/breath.
  const lowEnergy = arousal <= -0.25 || (input.energyTrendDb ?? 0) <= -3.5;
  const searchingCue =
    input.hasTrailingBreath === true ||
    input.trailingFiller === true ||
    (input.pitchSlopeHzPerS !== undefined && input.pitchSlopeHzPerS <= -6);

  if (lowEnergy && searchingCue) {
    return {
      phase: 'reflective_hold',
      targetSpeedRatio: round3(clamp(0.93, MIN_SPEED_RATIO, MAX_SPEED_RATIO)),
      clausePauseDeltaMs: 90,
      endpointPatienceMs: input.trailingFiller || input.hasTrailingBreath ? 2250 : 1950,
    };
  }

  // Elevated arousal / rushed tempo: entrain on turn 1, then gently down-regulate turns 2-4.
  const elevated = arousal >= 0.35 || tempoRatio >= 1.15;
  if (elevated) {
    const entrainedSpeed = clamp(1 + (tempoRatio - 1) * 0.25, 1.0, MAX_SPEED_RATIO);
    if (turn === 1) {
      return {
        phase: 'entrain',
        targetSpeedRatio: round3(entrainedSpeed),
        clausePauseDeltaMs: 20,
        endpointPatienceMs: 520,
      };
    }
    const downSteps = Math.min(3, turn - 1);
    const targetSpeed = clamp(entrainedSpeed - downSteps * 0.03, MIN_SPEED_RATIO, MAX_SPEED_RATIO);
    const pauseDelta = Math.min(MAX_CLAUSE_PAUSE_DELTA_MS, 40 + (downSteps - 1) * 45);
    return {
      phase: 'down_regulate',
      targetSpeedRatio: round3(targetSpeed),
      clausePauseDeltaMs: pauseDelta,
      endpointPatienceMs: 650 + downSteps * 80,
    };
  }

  // Crisp banter / everyday neutral flow: stay snappy without cutting mid-breath pauses.
  const neutralPatience =
    input.hasTrailingBreath || input.trailingFiller ? 1450 : tempoRatio >= 1.05 ? 380 : 450;

  return {
    phase: 'neutral',
    targetSpeedRatio: 1,
    clausePauseDeltaMs: 0,
    endpointPatienceMs: neutralPatience,
  };
}
