/**
 * Prosody signal bridges for the voice agent turn handler.
 * Extracted from turn-handler.ts (2,723 lines) to decompose the god-file into
 * focused, single-purpose modules.
 *
 * @module agents/voice-agent/turn-prosody-helpers
 */

import type { ProsodyFeatures } from '../../speech/audio-prosody/index.js';
import type { TurnInput as NaturalnessTurnInput } from '../../speech/naturalness/index.js';
import type { ProsodySignals } from '../../conversation/index.js';

/**
 * Map ProsodyFeatures (from audio analysis) to ProsodySignals (for concern detection).
 */
export function mapProsodyToConcernSignals(prosody: ProsodyFeatures): ProsodySignals {
  const strain = Math.min(1, (prosody.jitter || 0) * 2 + (prosody.breathiness || 0) * 0.5);
  const pitchInstability = Math.min(1, (prosody.pitchVariance || 0) / 80);

  const baselineSpeechRate = 150;
  const speechRateDeviation = prosody.speechRate
    ? (prosody.speechRate - baselineSpeechRate) / baselineSpeechRate
    : 0;

  const pauseIrregularity = Math.min(
    1,
    ((prosody.pauseFrequency || 0) / 10) * ((prosody.pauseDuration || 0) / 500)
  );

  const tremor =
    (prosody.shimmer || 0) > 0.15 ||
    prosody.voiceQuality === 'trembling' ||
    prosody.voiceQuality === 'strained';

  const energy = Math.min(1, Math.max(0, (prosody.energyMean + 60) / 60));

  return {
    strain,
    pitchInstability,
    speechRateDeviation,
    pauseIrregularity,
    tremor,
    energy,
  };
}

export function calculateStressFromProsody(prosody: ProsodyFeatures): number {
  const jitterContrib = Math.min(1, (prosody.jitter || 0) * 2);
  const shimmerContrib = Math.min(1, (prosody.shimmer || 0) * 1.5);
  const pitchVarContrib = Math.min(1, (prosody.pitchVariance || 0) / 100);
  const breathContrib = (prosody.breathiness || 0) * 0.5;

  return Math.min(
    1,
    jitterContrib * 0.3 + shimmerContrib * 0.25 + pitchVarContrib * 0.25 + breathContrib * 0.2
  );
}

function detectAnxietyMarkers(prosody: ProsodyFeatures): boolean {
  const jitterHigh = (prosody.jitter || 0) > 0.02;
  const pitchUnstable = (prosody.pitchVariance || 0) > 50;
  const speechFast = (prosody.speechRate || 150) > 180;

  return (jitterHigh && pitchUnstable) || (pitchUnstable && speechFast);
}

function detectBreathPattern(
  prosody: ProsodyFeatures
): 'normal' | 'shallow' | 'deep' | 'held' | 'irregular' | 'relaxing' {
  const pauseFreq = prosody.pauseFrequency || 0;
  const pauseDur = prosody.pauseDuration || 0;
  const breathiness = prosody.breathiness || 0;

  if (pauseFreq > 8 && pauseDur < 200) return 'shallow';
  if (pauseFreq < 2 && pauseDur > 1000) return 'held';
  if (breathiness > 0.4 && pauseDur > 500) return 'deep';
  if (pauseFreq > 5 && Math.abs(pauseDur - 400) > 300) return 'irregular';
  if ((prosody.speechRate || 150) < 120 && breathiness > 0.2) return 'relaxing';

  return 'normal';
}

/**
 * Build NaturalnessEngine input from turn handler context.
 */
export function buildNaturalnessInput(ctx: {
  sessionId: string;
  userId: string;
  turnNumber: number;
  userText: string;
  agentWordCount?: number;
  voiceEmotion?: {
    primary?: string;
    confidence?: number;
    prosody?: ProsodyFeatures;
  };
  emotionalResult?: {
    primary: string;
    distressLevel?: number;
  };
  userData?: {
    speechRateWPM?: number;
    pauseBeforeMs?: number;
  };
  userAskedQuestion?: boolean;
  agentInterrupted?: boolean;
  userInterrupted?: boolean;
}): NaturalnessTurnInput {
  const userWordCount = ctx.userText.split(/\s+/).filter(Boolean).length;
  const agentWordCount = ctx.agentWordCount ?? 0;

  const audio = ctx.voiceEmotion?.prosody
    ? {
        stressLevel: calculateStressFromProsody(ctx.voiceEmotion.prosody),
        anxietyMarkers: detectAnxietyMarkers(ctx.voiceEmotion.prosody),
        breathPattern: detectBreathPattern(ctx.voiceEmotion.prosody),
        voiceTremor: ctx.voiceEmotion.prosody.shimmer ?? 0,
        concernLevel: ctx.emotionalResult?.distressLevel ?? 0,
      }
    : undefined;

  return {
    audio,
    context: {
      sessionId: ctx.sessionId,
      userId: ctx.userId,
      turnNumber: ctx.turnNumber,
      userWordCount,
      agentWordCount,
      userEmotion: ctx.emotionalResult?.primary,
      userAskedQuestion: ctx.userAskedQuestion,
      silenceDurationMs: ctx.userData?.pauseBeforeMs,
      agentInterrupted: ctx.agentInterrupted,
      userInterrupted: ctx.userInterrupted,
    },
  };
}
