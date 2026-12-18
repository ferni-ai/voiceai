/**
 * Acoustic-Lexical Incongruence & Paralinguistic Affective Fusion (PAER / DuplexSLA)
 *
 * Detects when a caller's spoken words ("I'm totally fine") diverge from their
 * paralinguistic delivery (flattened pitch, slow cadence, heavy sighs, high pause
 * latency, or vocal tension), computing fused energy/stress estimates and
 * recommended prosodic pacing + restraint signals for the live voice loop.
 *
 * Pure L3 domain module: zero Firestore, vendor SDK, or env-flag imports.
 *
 * @module services/prosody-affect/incongruence-sensor
 */

type AffectFusionState =
  | 'masked_exhaustion'
  | 'masked_distress'
  | 'overwhelmed_congruent'
  | 'energized_congruent'
  | 'steady';

export interface ProsodyAffectInput {
  /** Pitch variance relative to caller baseline (1.0 = normal, < 0.65 = flat/drained, > 1.4 = tense). */
  pitchVarianceRatio: number;
  /** Speaking rate relative to baseline (1.0 = normal, < 0.75 = sluggish, > 1.3 = pressured). */
  speechRateRatio: number;
  /** Count of audible sighs or heavy exhales in the turn window (0..10). */
  sighCount: number;
  /** Pre-utterance pause latency relative to baseline (1.0 = normal, > 1.6 = heavy hesitation). */
  pauseLatencyRatio: number;
  /** Vocal loudness shift in dB relative to baseline (e.g. -6 = quiet/drained, +4 = intense). */
  energyDbDelta: number;
  /** Transcript lexical sentiment valence in [-1, 1]. */
  lexicalValence: number;
  /** Optional caller utterance text to check for classic minimizing phrases ("i'm fine", "all good"). */
  utteranceText?: string;
}

interface VoiceDeliveryTarget {
  paceMultiplier: number;
  pausePaddingMs: number;
  warmthBoost: number;
  triggerRestraint: boolean;
}

interface ProsodyAffectResult {
  affectState: AffectFusionState;
  acousticEnergy: number;
  acousticStress: number;
  incongruenceScore: number;
  maskingDetected: boolean;
  recommendedVoiceDelivery: VoiceDeliveryTarget;
  fusionDirective: string;
}

const MASKING_PHRASE_RE =
  /\b(i['’]?m\s+(totally\s+|completely\s+)?fine|all\s+good|no\s+worries|it['’]?s\s+fine|i['’]?m\s+okay|don['’]?t\s+worry\s+about\s+me)\b/i;

function clamp(val: number, min: number, max: number): number {
  return Number.isFinite(val) ? Math.max(min, Math.min(max, val)) : min;
}

function round4(val: number): number {
  return Number(val.toFixed(4));
}

/**
 * Fuses live acoustic/paralinguistic cues with lexical valence to catch masked
 * exhaustion or distress and recommend prosodic delivery + restraint.
 */
export function analyzeProsodyIncongruence(input: ProsodyAffectInput): ProsodyAffectResult {
  const pitchVar = clamp(input.pitchVarianceRatio, 0.1, 3);
  const speechRate = clamp(input.speechRateRatio, 0.25, 2.5);
  const sighs = clamp(Math.floor(input.sighCount), 0, 10);
  const pauseRatio = clamp(input.pauseLatencyRatio, 0.2, 4);
  const dbDelta = clamp(input.energyDbDelta, -18, 12);
  const lexicalVal = clamp(input.lexicalValence, -1, 1);

  const flatPitchDrain = clamp((0.85 - pitchVar) / 0.55, 0, 1);
  const slowRateDrain = clamp((0.9 - speechRate) / 0.45, 0, 1);
  const quietDrain = clamp((-1.5 - dbDelta) / 8, 0, 1);
  const sighBurden = clamp(sighs / 2.5, 0, 1);
  const pauseBurden = clamp((pauseRatio - 1.15) / 1.2, 0, 1);
  const pressuredTension = clamp(
    0.5 * clamp((speechRate - 1.2) / 0.6, 0, 1) + 0.5 * clamp((pitchVar - 1.3) / 0.8, 0, 1),
    0,
    1
  );

  const depletionScore = clamp(
    0.3 * flatPitchDrain +
      0.25 * slowRateDrain +
      0.2 * quietDrain +
      0.15 * sighBurden +
      0.1 * pauseBurden,
    0,
    1
  );
  const acousticEnergy = clamp(1 - depletionScore * 0.85, 0.05, 1);
  const acousticStress = clamp(
    0.45 * pressuredTension + 0.3 * sighBurden + 0.25 * pauseBurden + 0.2 * depletionScore,
    0,
    1
  );

  const acousticValence = clamp(
    1 - 1.4 * Math.max(depletionScore, pressuredTension) - 0.3 * sighBurden,
    -1,
    1
  );
  const hasMaskingPhrase =
    typeof input.utteranceText === 'string' && MASKING_PHRASE_RE.test(input.utteranceText);

  const positiveWordsVsHeavyVoice = clamp((lexicalVal - acousticValence) / 1.5, 0, 1);
  const incongruenceScore = clamp(
    positiveWordsVsHeavyVoice +
      (hasMaskingPhrase && (depletionScore >= 0.45 || acousticStress >= 0.5) ? 0.22 : 0),
    0,
    1
  );
  const maskingDetected =
    incongruenceScore >= 0.48 && (depletionScore >= 0.45 || acousticStress >= 0.5);

  let affectState: AffectFusionState = 'steady';
  if (maskingDetected && depletionScore >= pressuredTension) {
    affectState = 'masked_exhaustion';
  } else if (maskingDetected) {
    affectState = 'masked_distress';
  } else if (depletionScore >= 0.6 || acousticStress >= 0.65) {
    affectState = 'overwhelmed_congruent';
  } else if (acousticEnergy >= 0.72 && lexicalVal >= 0.25 && acousticStress <= 0.35) {
    affectState = 'energized_congruent';
  }

  const triggerRestraint =
    affectState === 'masked_exhaustion' ||
    affectState === 'masked_distress' ||
    affectState === 'overwhelmed_congruent';

  const paceMultiplier = triggerRestraint
    ? 0.88
    : affectState === 'energized_congruent'
      ? 1.04
      : 0.98;
  const pausePaddingMs = triggerRestraint ? 320 : 120;
  const warmthBoost = triggerRestraint ? 0.85 : 0.45;

  let fusionDirective: string;
  if (affectState === 'masked_exhaustion') {
    fusionDirective =
      'Their words sound upbeat, but their voice sounds drained. Slow your pace, soften your tone, skip extra tasks, and gently check how their energy really feels.';
  } else if (affectState === 'masked_distress') {
    fusionDirective =
      'Their voice carries tension underneath calm words. Give them breathing room, stay steady and warm, and ask one soft open question.';
  } else if (affectState === 'overwhelmed_congruent') {
    fusionDirective =
      'Both words and voice show heavy load. Keep your reply short, calm, and protective of their bandwidth.';
  } else if (affectState === 'energized_congruent') {
    fusionDirective =
      'Energy and tone are aligned and bright. Match their momentum cleanly and support forward motion.';
  } else {
    fusionDirective = 'Voice and words are aligned and steady. Keep delivery natural and grounded.';
  }

  return {
    affectState,
    acousticEnergy: round4(acousticEnergy),
    acousticStress: round4(acousticStress),
    incongruenceScore: round4(incongruenceScore),
    maskingDetected,
    recommendedVoiceDelivery: {
      paceMultiplier,
      pausePaddingMs,
      warmthBoost,
      triggerRestraint,
    },
    fusionDirective,
  };
}
