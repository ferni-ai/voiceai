/**
 * Context-Conditioned Expressive TTS & Prosody Controller (`EXPRESSIVE_TTS_PROSODY`, off by default).
 *
 * Bridges real-time Rust perception (`VocalEntrainer` + acoustic scene cues) and multi-week
 * longitudinal vocal reads into:
 *  1. Dynamic within-turn Cartesia Sonic 3.x generation parameters (`speed`, `volume`,
 *     `emotion`, `continueContext` for SSM prosodic continuity across turns)
 *  2. Rust `PostTtsProcessor` / `DuplexMixer` warmth & loudness trims
 *  3. 0-250 ms reflex nonverbal micro-reactions (opening inhale / empathetic sigh / inline
 *     laughter permission) while the deliberative LLM generates the main reply.
 *
 * @module speech/tts-gateway/expressive-prosody-controller
 */

import { flagOn, type Env } from '../../config/env-flag.js';

export function expressiveTtsProsodyOn(env: Env = process.env): boolean {
  return flagOn('EXPRESSIVE_TTS_PROSODY', env);
}

export type ExpressiveEmotion =
  'neutral' | 'content' | 'calm' | 'sympathetic' | 'curious' | 'excited';

export interface LongitudinalRegisterHint {
  readonly state:
    'baseline_normal' | 'flat_or_fatigued' | 'strained_or_tense' | 'elevated_or_wired';
  readonly tempoScale: number;
  readonly gainTrimDb: number;
  readonly warmthShelfDb: number;
  readonly emotionHint: ExpressiveEmotion;
}

export interface ExpressiveProsodyInput {
  /** Bounded Rust VocalEntrainer output (tempoRatio 0.92..1.08, gainTrimDb -4.5..2.5) */
  readonly entrainment?: {
    readonly tempoRatio: number;
    readonly gainTrimDb: number;
    readonly warmthShelfDb: number;
    readonly intimacyMode: boolean;
  };
  /** Optional 4-second longitudinal opening vocal read (Item #5) */
  readonly longitudinalHint?: LongitudinalRegisterHint | null;
  /** Conversational affect / emotional arc label */
  readonly conversationEmotion?: string;
  /** Most recent acoustic scene event from Rust perception */
  readonly sceneEvent?: string | null;
  /** True when caller is speaking right after a previous agent turn (preserve SSM continuity) */
  readonly preserveSsmContext?: boolean;
  /** True on high-stakes/crisis turns: forces calm, steady, zero-laughter delivery */
  readonly isCrisisTurn?: boolean;
}

export interface ReflexOverlayPlan {
  readonly kind: 'breath' | 'sigh';
  readonly durationMs: number;
  readonly intensity: number;
}

export interface ExpressiveTtsDirective {
  /** Cartesia Sonic speaking speed multiplier (0.82..1.18) */
  readonly sonicSpeed: number;
  /** Cartesia Sonic output volume multiplier (0.72..1.15) */
  readonly sonicVolume: number;
  /** Cartesia Sonic emotion label (null lets Sonic infer naturally from text) */
  readonly sonicEmotion: ExpressiveEmotion | null;
  /** Keep Cartesia Sonic SSM continuation context alive across clauses/turns */
  readonly continueContext: boolean;
  /** Allow inline `[laughter]` contagion when caller just laughed and turn is non-crisis */
  readonly allowInlineLaughter: boolean;
  /** Bounded Rust DuplexMixer loudness trim (dB) */
  readonly mixerGainTrimDb: number;
  /** Bounded Rust PostTtsProcessor low-shelf warmth (dB) */
  readonly warmthShelfDb: number;
  /** Optional 0-250 ms Layer-2 reflex nonverbal while waiting for Sonic first audio byte */
  readonly reflexOverlay: ReflexOverlayPlan | null;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const round3 = (v: number): number => Math.round(v * 1000) / 1000;

const EMOTION_MAP: Readonly<Record<string, ExpressiveEmotion>> = {
  sad: 'sympathetic',
  empathetic: 'sympathetic',
  distressed: 'sympathetic',
  grief: 'sympathetic',
  anxious: 'calm',
  tense: 'calm',
  calm: 'calm',
  supportive: 'calm',
  excited: 'excited',
  celebratory: 'excited',
  happy: 'excited',
  curious: 'curious',
  playful: 'curious',
  warm: 'content',
  content: 'content',
};

function mapConversationEmotion(raw: string | undefined): ExpressiveEmotion | null {
  if (!raw) return null;
  return EMOTION_MAP[raw.trim().toLowerCase()] ?? null;
}

function chooseReflexOverlay(
  input: ExpressiveProsodyInput,
  emotion: ExpressiveEmotion | null
): ReflexOverlayPlan | null {
  if (input.isCrisisTurn) return null;
  if (input.sceneEvent === 'sniffle_or_cry' || emotion === 'sympathetic') {
    return { kind: 'sigh', durationMs: 420, intensity: 0.45 };
  }
  if (input.entrainment?.intimacyMode) {
    return { kind: 'breath', durationMs: 260, intensity: 0.4 };
  }
  return null;
}

function resolveEmotion(input: ExpressiveProsodyInput): ExpressiveEmotion | null {
  const fromConv = mapConversationEmotion(input.conversationEmotion);
  if (fromConv) return fromConv;
  if (input.longitudinalHint && input.longitudinalHint.state !== 'baseline_normal') {
    return input.longitudinalHint.emotionHint;
  }
  return input.entrainment?.intimacyMode ? 'calm' : null;
}

const CRISIS_DIRECTIVE: ExpressiveTtsDirective = {
  sonicSpeed: 0.92,
  sonicVolume: 0.92,
  sonicEmotion: 'calm',
  continueContext: false,
  allowInlineLaughter: false,
  mixerGainTrimDb: -1.0,
  warmthShelfDb: 1.5,
  reflexOverlay: null,
};

function computeAcousticGains(input: ExpressiveProsodyInput): {
  readonly sonicSpeed: number;
  readonly sonicVolume: number;
  readonly mixerGainTrimDb: number;
  readonly warmthShelfDb: number;
} {
  const ent = input.entrainment;
  const lon = input.longitudinalHint;
  const tempoRatio = ent?.tempoRatio ?? 1;
  const lonTempo = lon?.tempoScale ?? 1;
  const entGain = ent?.gainTrimDb ?? 0;
  const lonGain = lon?.gainTrimDb ?? 0;
  const entWarmth = ent?.warmthShelfDb ?? 0;
  const lonWarmth = lon?.warmthShelfDb ?? 0;

  const combinedGainDb = clamp(entGain + lonGain * 0.6, -5, 2.5);
  return {
    sonicSpeed: round3(clamp(tempoRatio * lonTempo, 0.82, 1.18)),
    sonicVolume: round3(clamp(Math.pow(10, (combinedGainDb * 0.5) / 20), 0.72, 1.15)),
    mixerGainTrimDb: round3(combinedGainDb * 0.5),
    warmthShelfDb: round3(clamp(Math.max(entWarmth, lonWarmth), 0, 3.5)),
  };
}

/**
 * Compute continuous expressive Sonic + Rust DSP parameters from live acoustic + longitudinal cues.
 */
export function computeExpressiveTtsDirective(
  input: ExpressiveProsodyInput
): ExpressiveTtsDirective {
  if (input.isCrisisTurn) return CRISIS_DIRECTIVE;

  const gains = computeAcousticGains(input);
  const sonicEmotion = resolveEmotion(input);
  const allowInlineLaughter =
    input.sceneEvent === 'laughter_burst' &&
    sonicEmotion !== 'sympathetic' &&
    input.longitudinalHint?.state !== 'flat_or_fatigued';

  return {
    ...gains,
    sonicEmotion,
    continueContext: input.preserveSsmContext ?? true,
    allowInlineLaughter,
    reflexOverlay: chooseReflexOverlay(input, sonicEmotion),
  };
}
