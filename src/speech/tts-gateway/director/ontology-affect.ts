/**
 * Wire 1 (ONTOLOGY_COMPOUNDING_WIRES=on): Ontology affect & sensitivity ->
 * SPEECH_DIRECTOR / VOICE_ATTUNE softening and prosody directives.
 *
 * When the active turn touches a `let_them_lead` or `delicate` claim, heavy
 * negative affect, or a high-probability risk prediction, the voice slows,
 * softens, prefers calm/sympathetic tone, and suppresses laughter. Off by
 * default: returns undefined for byte-identical baseline speech output.
 *
 * @module speech/tts-gateway/director/ontology-affect
 */

import { flagOn, type Env } from '../../../config/env-flag.js';
import { createLogger } from '../../../utils/safe-logger.js';
import type { CallerState } from './attune.js';
import type { EmotionDecision, StableEmotion } from './emotion.js';

const log = createLogger({ module: 'OntologyAffectWire' });

type OntologySensitivity = 'normal' | 'delicate' | 'let_them_lead';

export interface OntologyAffectSignal {
  sensitivity?: OntologySensitivity;
  affect?: {
    /** Negative values indicate heavy/distressed affect (-1..1). */
    valence?: number;
    /** Arousal level (0..1). */
    arousal?: number;
    label?: string;
  };
  riskPrediction?: {
    kind: 'risk' | 'anticipation' | 'opportunity';
    probability: number;
    domain?: string;
  };
}

export interface OntologyVoiceDirective {
  soften: true;
  callerStateOverride: CallerState;
  speedCap: number;
  volumeCap: number;
  suppressLaughter: boolean;
  emotionHint: StableEmotion;
  reason: 'let_them_lead' | 'delicate' | 'high_risk' | 'heavy_affect';
}

const SOFTEN_SPEED_CAP = 0.86;
const SOFTEN_VOLUME_CAP = 0.85;
const DELICATE_SPEED_CAP = 0.91;
const DELICATE_VOLUME_CAP = 0.9;
const HIGH_RISK_PROBABILITY = 0.7;
const HEAVY_AFFECT_VALENCE = -0.4;

/**
 * Derive a voice-softening directive from ontology affect/sensitivity signals.
 * Returns undefined when ONTOLOGY_COMPOUNDING_WIRES is off or no softening applies.
 */
export function deriveOntologyVoiceDirective(
  signal: OntologyAffectSignal | undefined,
  env: Env = process.env
): OntologyVoiceDirective | undefined {
  if (!flagOn('ONTOLOGY_COMPOUNDING_WIRES', env) || !signal) return undefined;

  if (signal.sensitivity === 'let_them_lead') {
    const directive: OntologyVoiceDirective = {
      soften: true,
      callerStateOverride: 'low',
      speedCap: SOFTEN_SPEED_CAP,
      volumeCap: SOFTEN_VOLUME_CAP,
      suppressLaughter: true,
      emotionHint: 'calm',
      reason: 'let_them_lead',
    };
    log.info(
      {
        event: 'ONTOLOGY_VOICE_SOFTEN',
        sensitivity: signal.sensitivity,
        reason: directive.reason,
        speedCap: directive.speedCap,
        volumeCap: directive.volumeCap,
        suppressLaughter: directive.suppressLaughter,
      },
      'Ontology affect directive applied'
    );
    return directive;
  }

  if (
    signal.riskPrediction?.kind === 'risk' &&
    Number.isFinite(signal.riskPrediction.probability) &&
    signal.riskPrediction.probability >= HIGH_RISK_PROBABILITY
  ) {
    const directive: OntologyVoiceDirective = {
      soften: true,
      callerStateOverride: 'low',
      speedCap: SOFTEN_SPEED_CAP,
      volumeCap: SOFTEN_VOLUME_CAP,
      suppressLaughter: true,
      emotionHint: 'calm',
      reason: 'high_risk',
    };
    log.info(
      {
        event: 'ONTOLOGY_VOICE_SOFTEN',
        sensitivity: signal.sensitivity ?? 'normal',
        reason: directive.reason,
        speedCap: directive.speedCap,
        volumeCap: directive.volumeCap,
      },
      'Ontology affect directive applied'
    );
    return directive;
  }

  if (signal.sensitivity === 'delicate') {
    const directive: OntologyVoiceDirective = {
      soften: true,
      callerStateOverride: 'low',
      speedCap: DELICATE_SPEED_CAP,
      volumeCap: DELICATE_VOLUME_CAP,
      suppressLaughter: true,
      emotionHint: 'calm',
      reason: 'delicate',
    };
    log.info(
      {
        event: 'ONTOLOGY_VOICE_SOFTEN',
        sensitivity: signal.sensitivity,
        reason: directive.reason,
        speedCap: directive.speedCap,
        volumeCap: directive.volumeCap,
      },
      'Ontology affect directive applied'
    );
    return directive;
  }

  if (
    typeof signal.affect?.valence === 'number' &&
    Number.isFinite(signal.affect.valence) &&
    signal.affect.valence <= HEAVY_AFFECT_VALENCE
  ) {
    const directive: OntologyVoiceDirective = {
      soften: true,
      callerStateOverride: 'low',
      speedCap: DELICATE_SPEED_CAP,
      volumeCap: DELICATE_VOLUME_CAP,
      suppressLaughter: true,
      emotionHint: 'calm',
      reason: 'heavy_affect',
    };
    log.info(
      {
        event: 'ONTOLOGY_VOICE_SOFTEN',
        sensitivity: signal.sensitivity ?? 'normal',
        reason: directive.reason,
        speedCap: directive.speedCap,
        volumeCap: directive.volumeCap,
      },
      'Ontology affect directive applied'
    );
    return directive;
  }

  return undefined;
}

/**
 * Clamp computed speed/volume/emotion under an active ontology softening directive.
 */
export function applyOntologySoftening(
  directive: OntologyVoiceDirective | undefined,
  current: { speed: number; volume: number; emotion: EmotionDecision }
): { speed: number; volume: number; emotion: EmotionDecision } {
  if (!directive?.soften) return current;
  const speed = Math.min(current.speed, directive.speedCap);
  const volume = Math.min(current.volume, directive.volumeCap);
  const emotion: EmotionDecision =
    current.emotion.emotion === 'sympathetic' || current.emotion.emotion === 'calm'
      ? current.emotion
      : { emotion: directive.emotionHint, source: 'session' };
  return { speed, volume, emotion };
}
