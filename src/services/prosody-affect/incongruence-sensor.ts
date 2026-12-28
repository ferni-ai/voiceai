/**
 * Acoustic-Lexical Incongruence Adapter over `voice-mismatch.ts` (PAER / DuplexSLA)
 *
 * Maps continuous baseline-relative paralinguistic deltas (pitch variance,
 * speaking rate, sigh count, pre-utterance pause latency, loudness delta) into
 * `VoiceEmotionResult` and delegates mismatch classification, masking-phrase
 * detection, and suggested approaches to the single canonical detector in
 * `src/intelligence/detectors/voice-mismatch.ts`.
 *
 * Endpoint-only adapter behind `FRONTIER_PROSODY_INCONGRUENCE`; live voice-loop
 * client integration will pass call-level `safetyHold` (crisis/support/minor).
 *
 * @module services/prosody-affect/incongruence-sensor
 */

import {
  detectMismatch,
  type MismatchResult,
} from '../../intelligence/detectors/voice-mismatch.js';
import type { VoiceEmotionResult } from '../../speech/audio-prosody.js';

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
  /** Optional caller utterance text forwarded to `voice-mismatch.ts` (`detectMismatch`). */
  utteranceText?: string;
  /** True when call-level crisis, support, or minor hold is active (suppresses surfacing directives). */
  safetyHold?: boolean;
}

interface VoiceDeliveryTarget {
  paceMultiplier: number;
  pausePaddingMs: number;
  warmthBoost: number;
  triggerRestraint: boolean;
}

interface ProsodyAffectResult {
  mismatch: MismatchResult;
  acousticEnergy: number;
  acousticStress: number;
  incongruenceScore: number;
  maskingDetected: boolean;
  safetySuppressed: boolean;
  recommendedVoiceDelivery: VoiceDeliveryTarget;
  fusionDirective: string;
}

const EXTRA_ENDPOINT_MASKING_RE = /\b(?:i['’]?m\s+totally\s+fine|all\s+good|no\s+worries)\b/i;
const NEGATION_PREFIX_RE =
  /\b(?:not|never|hardly|barely|isn['’]?t|aren['’]?t|wasn['’]?t|weren['’]?t|don['’]?t|doesn['’]?t)(?:\s+\w+){0,3}\s*$/i;

function normalizeEndpointMaskingText(text: string): string {
  const match = EXTRA_ENDPOINT_MASKING_RE.exec(text);
  if (!match) return text;
  const prefix = text.slice(0, match.index);
  if (NEGATION_PREFIX_RE.test(prefix)) return text;
  return `${text} i'm fine`;
}

function clamp(val: number, min: number, max: number): number {
  return Number.isFinite(val) ? Math.max(min, Math.min(max, val)) : min;
}

function round4(val: number): number {
  return Number(val.toFixed(4));
}

function buildVoiceEmotionFromProsody(
  pitchVar: number,
  speechRate: number,
  sighs: number,
  pauseRatio: number,
  dbDelta: number,
  depletionScore: number,
  pressuredTension: number,
  acousticStress: number,
  acousticValence: number
): VoiceEmotionResult {
  const isAnxious = pressuredTension >= 0.45 || (acousticStress >= 0.55 && speechRate >= 1.15);
  const isDrained = depletionScore >= 0.45;
  const primary = isAnxious
    ? 'anxious'
    : isDrained
      ? 'sad'
      : acousticValence >= 0.35
        ? 'happy'
        : 'neutral';

  const signalStrength = Math.max(depletionScore, pressuredTension, Math.abs(acousticValence));
  const confidence = clamp(0.45 + 0.5 * signalStrength, 0.45, 0.95);
  const arousal = clamp(
    0.5 + 0.45 * pressuredTension - 0.45 * depletionScore + (acousticValence > 0.35 ? 0.2 : 0),
    -1,
    1
  );

  const paralinguisticEvents = Array.from({ length: sighs }, (_, idx) => ({
    kind: 'sigh' as const,
    confidence: 0.8,
    timestampMs: idx * 500,
    durationMs: 320,
  }));

  return {
    primary,
    confidence,
    valence: acousticValence,
    arousal,
    dominance: clamp(0.5 - 0.35 * depletionScore, -1, 1),
    stressLevel: acousticStress,
    anxietyMarkers: isAnxious || sighs >= 2,
    prosody: {
      pitchMean: 150,
      pitchVariance: pitchVar * 25,
      pitchRange: pitchVar * 80,
      pitchContour: pitchVar < 0.7 ? 'flat' : pitchVar > 1.3 ? 'rising' : 'dynamic',
      energyMean: -20 + dbDelta,
      energyVariance: 4,
      energyPeaks: 2,
      speechRate: speechRate * 4,
      pauseDuration: pauseRatio * 350,
      pauseFrequency: pauseRatio * 8,
      jitter: 0.01,
      shimmer: 0.03,
      breathiness: clamp(0.2 + 0.12 * sighs, 0, 1),
      paralinguisticEvents,
      measuredVoiceQuality: true,
      utteranceDuration: 3000,
      speakingRatio: clamp(0.75 / Math.max(0.5, pauseRatio), 0.15, 0.95),
    },
    sampleCount: 1,
    processingTimeMs: 0,
  };
}

/**
 * Evaluates continuous acoustic-prosody deltas through `voice-mismatch.ts`
 * and returns canonical mismatch classification + recommended pacing targets.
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

  const voiceEmotion = buildVoiceEmotionFromProsody(
    pitchVar,
    speechRate,
    sighs,
    pauseRatio,
    dbDelta,
    depletionScore,
    pressuredTension,
    acousticStress,
    acousticValence
  );
  const lexicalEmotion = {
    primary: lexicalVal >= 0.2 ? 'happy' : lexicalVal <= -0.25 ? 'sad' : 'neutral',
    confidence: clamp(0.55 + 0.4 * Math.abs(lexicalVal), 0.55, 0.95),
  };

  const rawMismatch = detectMismatch(
    normalizeEndpointMaskingText(input.utteranceText ?? ''),
    voiceEmotion,
    lexicalEmotion
  );
  const safetySuppressed = input.safetyHold === true;
  const mismatch: MismatchResult = safetySuppressed
    ? { ...rawMismatch, shouldSurface: false, surfacePhrase: undefined }
    : rawMismatch;

  const incongruenceScore = clamp(
    Math.max(mismatch.hasMismatch ? mismatch.confidence : 0, (lexicalVal - acousticValence) / 1.5),
    0,
    1
  );
  const maskingDetected = mismatch.hasMismatch;
  const triggerRestraint =
    safetySuppressed || maskingDetected || depletionScore >= 0.6 || acousticStress >= 0.65;

  const paceMultiplier = triggerRestraint
    ? 0.88
    : acousticEnergy >= 0.72 && lexicalVal >= 0.25
      ? 1.04
      : 0.98;
  const pausePaddingMs = triggerRestraint ? 320 : 120;
  const warmthBoost = triggerRestraint ? 0.85 : 0.45;
  const fusionDirective = safetySuppressed ? '' : mismatch.suggestedApproach;

  return {
    mismatch,
    acousticEnergy: round4(acousticEnergy),
    acousticStress: round4(acousticStress),
    incongruenceScore: round4(incongruenceScore),
    maskingDetected,
    safetySuppressed,
    recommendedVoiceDelivery: {
      paceMultiplier,
      pausePaddingMs,
      warmthBoost,
      triggerRestraint,
    },
    fusionDirective,
  };
}
