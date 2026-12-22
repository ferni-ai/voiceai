/**
 * Audio-Direct Baseline-Calibrated Acoustic Affect Vector Domain Engine.
 *
 * Pure L3:affect hexagonal domain module: zero I/O, vendor SDK, or flag imports.
 * Projects caller-relative prosodic deltas (pitch semitones vs personal baseline,
 * energy dB vs baseline, speaking rate ratio, pitch slope, stress) into a bounded
 * continuous AcousticAffectVector and a D4-clean spoken attunement cue.
 *
 * Safety & voice invariants:
 * - Strictly suppresses spoken attunement hints (`attunementHint = null`) whenever
 *   `crisisActive` is true so crisis guidance owns the turn completely.
 * - All attunement cues obey D4 spoken hygiene (no em dashes, ellipses, or stage notes).
 *
 * @module services/emotion-analysis/domain/acoustic-affect-vector
 */

type AcousticAffectState =
  'flat_tired' | 'tense_activated' | 'subdued_heavy' | 'bright_engaged' | 'steady';

interface AcousticAffectInput {
  /** Turn median pitch relative to caller baseline in semitones (0 = usual). */
  readonly pitchRelSt: number;
  /** Turn median energy relative to caller baseline in dB (0 = usual). */
  readonly energyRelDb: number;
  /** Speaking rate relative to caller baseline (1 = usual). */
  readonly rateRel: number;
  /** Pitch slope over final second in semitones/sec (negative = falling). */
  readonly pitchSlopeStPerS?: number;
  /** Voiced duration in milliseconds. */
  readonly voicedMs: number;
  /** Acoustic prosody confidence in [0, 1]. */
  readonly confidence: number;
  /** Optional model-derived vocal valence in [-1, 1]. */
  readonly vocalValence?: number;
  /** Optional model-derived arousal in [0, 1] or [-1, 1]. */
  readonly vocalArousal?: number;
  /** Optional stress score in [0, 1]. */
  readonly stressLevel?: number;
  /** Optional text valence in [-1, 1] to detect masked affect ("I'm fine" in a drained voice). */
  readonly textValence?: number;
  /** When true, suppresses all coaching/attunement cues so crisis guidance stands alone. */
  readonly crisisActive?: boolean;
}

export interface AcousticAffectVector {
  /** Continuous valence estimate in [-1, 1]. */
  readonly valence: number;
  /** Continuous arousal estimate in [-1, 1]. */
  readonly arousal: number;
  /** Acoustic tension estimate in [0, 1]. */
  readonly tension: number;
  /** Acoustic fatigue / flatness estimate in [0, 1]. */
  readonly fatigue: number;
  /** True when words read positive while voice sounds heavy, flat, or tense. */
  readonly voiceWordsMismatch: boolean;
  /** Discrete state summary for downstream turn policy and telemetry. */
  readonly state: AcousticAffectState;
  /** Calibrated confidence in [0, 1]. */
  readonly confidence: number;
  /** Concise D4-clean spoken attunement hint, or null when steady, low-confidence, or in crisis. */
  readonly attunementHint: string | null;
}

const MIN_HINT_CONFIDENCE = 0.4;
const MIN_VOICED_MS = 400;

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

const round3 = (value: number): number => Math.round(value * 1000) / 1000;

const HINTS: Record<Exclude<AcousticAffectState, 'steady'>, string> = {
  flat_tired:
    'Their voice sounds lower and slower than usual. Keep your reply unhurried, gentle, and brief with no big questions.',
  tense_activated:
    'Their voice carries noticeable tension and pace. Slow your own cadence, keep your tone steady, and give them room before problem solving.',
  subdued_heavy:
    'Their voice sounds quiet and weighed down. Stay warm and close, mirror the weight lightly, and avoid rushing to cheer them up.',
  bright_engaged:
    'Their voice sounds energized and bright relative to baseline. Match their warmth and energy naturally.',
};

const MISMATCH_HINT =
  'Their words sound upbeat, yet their voice carries clear fatigue or tension. Stay gently curious without calling out the mismatch directly.';

/**
 * Compute a bounded, baseline-calibrated AcousticAffectVector from caller-relative prosody.
 */
export function computeAcousticAffectVector(input: AcousticAffectInput): AcousticAffectVector {
  const pitchSt = Number.isFinite(input.pitchRelSt) ? input.pitchRelSt : 0;
  const energyDb = Number.isFinite(input.energyRelDb) ? input.energyRelDb : 0;
  const rateDelta = Number.isFinite(input.rateRel) ? input.rateRel - 1 : 0;
  const slope = Number.isFinite(input.pitchSlopeStPerS ?? 0) ? (input.pitchSlopeStPerS ?? 0) : 0;
  const stress = clamp(input.stressLevel ?? 0, 0, 1);

  const voicedFactor =
    input.voicedMs < MIN_VOICED_MS ? 0 : clamp((input.voicedMs - 200) / 1300, 0.25, 1);
  const confidence = round3(clamp(input.confidence * voicedFactor, 0, 1));

  // Arousal combines relative energy, speaking pace, and pitch elevation.
  const acousticArousal = clamp(
    (energyDb / 8) * 0.45 + (rateDelta / 0.35) * 0.35 + (pitchSt / 4) * 0.2,
    -1,
    1
  );
  const blendedArousal =
    typeof input.vocalArousal === 'number' && Number.isFinite(input.vocalArousal)
      ? clamp(acousticArousal * 0.65 + clamp(input.vocalArousal * 2 - 1, -1, 1) * 0.35, -1, 1)
      : acousticArousal;

  // Tension rises with elevated pitch, rushed pace, raised energy, and acoustic stress.
  const tension = round3(
    clamp(
      Math.max(0, pitchSt / 5) * 0.3 +
        Math.max(0, rateDelta / 0.4) * 0.3 +
        Math.max(0, energyDb / 10) * 0.15 +
        stress * 0.45,
      0,
      1
    )
  );

  // Fatigue rises with dropped energy, slowed rate, lowered pitch, and falling final contour.
  const fatigue = round3(
    clamp(
      Math.max(0, -energyDb / 7) * 0.4 +
        Math.max(0, -rateDelta / 0.35) * 0.35 +
        Math.max(0, -pitchSt / 4) * 0.15 +
        Math.max(0, -slope / 4) * 0.1,
      0,
      1
    )
  );

  // Valence tilts negative under high tension or heavy fatigue, positive when bright without tension.
  const prosodyValence = clamp(
    (pitchSt / 6) * 0.25 + (energyDb / 10) * 0.2 - tension * 0.5 - fatigue * 0.4,
    -1,
    1
  );
  const valence = round3(
    typeof input.vocalValence === 'number' && Number.isFinite(input.vocalValence)
      ? clamp(prosodyValence * 0.55 + clamp(input.vocalValence, -1, 1) * 0.45, -1, 1)
      : prosodyValence
  );

  let state: AcousticAffectState = 'steady';
  if (tension >= 0.55 && blendedArousal >= 0.15) {
    state = 'tense_activated';
  } else if (fatigue >= 0.55 && blendedArousal <= -0.25) {
    state = valence <= -0.25 ? 'subdued_heavy' : 'flat_tired';
  } else if (valence <= -0.35 && blendedArousal < 0.1) {
    state = 'subdued_heavy';
  } else if (blendedArousal >= 0.3 && valence >= 0.2 && tension < 0.45) {
    state = 'bright_engaged';
  }

  const voiceWordsMismatch =
    typeof input.textValence === 'number' &&
    Number.isFinite(input.textValence) &&
    input.textValence >= 0.25 &&
    (fatigue >= 0.55 || tension >= 0.6 || valence <= -0.3);

  let attunementHint: string | null = null;
  if (!input.crisisActive && confidence >= MIN_HINT_CONFIDENCE) {
    if (voiceWordsMismatch) {
      attunementHint = MISMATCH_HINT;
    } else if (state !== 'steady') {
      attunementHint = HINTS[state];
    }
  }

  return {
    valence,
    arousal: round3(blendedArousal),
    tension,
    fatigue,
    voiceWordsMismatch,
    state,
    confidence,
    attunementHint,
  };
}
