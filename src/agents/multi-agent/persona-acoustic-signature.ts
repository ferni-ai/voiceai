/**
 * Per-Persona Acoustic Signatures & Paralinguistic Reflexes (`PERSONA_ACOUSTIC_SIGNATURE`, off by default).
 *
 * Grounded in peer-reviewed human interaction & psychoacoustic research so every Ferni
 * persona feels unmistakably alive, quirky, and unique at the raw audio plane — not just in prompts:
 * - Tartter (1980) "Happy Talk": audible smiling raises upper-mid formants (+1.2 to +2.2 dB @ 3.2 kHz)
 * - Provine (1992) Contagious Laughter: caller laughter triggers a sub-150 ms shared-delight smile bloom
 * - Stivers et al. (2009) & Levinson (2016): distinct individual turn-taking rhythms & comedic beats
 * - Empathetic breath/sigh warmth: low-shelf proximity bloom (+1.5 dB @ 220 Hz) + gentle cadence shift
 *
 * @module agents/multi-agent/persona-acoustic-signature
 */

import { flagOn, type Env } from '../../config/env-flag.js';

export function personaAcousticSignatureOn(env: Env = process.env): boolean {
  return flagOn('PERSONA_ACOUSTIC_SIGNATURE', env);
}

export interface PersonaAcousticSignature {
  readonly personaId: string;
  /** Baseline upper-mid presence/smile brightness shelf in dB (~3.2 kHz). */
  readonly presenceShelfDb: number;
  /** Baseline low-mid chest warmth shelf in dB (~220 Hz). */
  readonly warmthShelfDb: number;
  /** Conversational rhythm bias applied to VAP endpointing floor (-40 snappy .. +95 unhurried). */
  readonly turnGapBiasMs: number;
  /** Baseline speaking tempo multiplier bias (0.93 unhurried .. 1.06 energetic). */
  readonly tempoBias: number;
  /** How strongly this persona mirrors caller energy/tempo (0.3 calm anchor .. 0.95 empathetic mirror). */
  readonly entrainmentDepth: number;
  /** Extra smile-EQ boost (dB) on caller laughter/amusement. */
  readonly laughSmileBoostDb: number;
  /** Sonic-3 emotion tag triggered by caller laughter contagion. */
  readonly laughEmotion: string;
  /** One-shot quirky delivery note when caller laughs. */
  readonly laughCue: string;
  /** One-shot empathetic delivery note when caller lets out a sigh. */
  readonly sighCue: string;
  /** One-shot delivery note when caller gasps in surprise/delight. */
  readonly gaspCue: string;
}

const DEFAULT_SIGNATURE: PersonaAcousticSignature = {
  personaId: 'ferni',
  presenceShelfDb: 0.4,
  warmthShelfDb: 1.1,
  turnGapBiasMs: 20,
  tempoBias: 0.98,
  entrainmentDepth: 0.72,
  laughSmileBoostDb: 1.5,
  laughEmotion: 'amused',
  laughCue: 'Caller chuckled — lean into warm, unhurried dry wit with an audible smile.',
  sighCue: 'Caller let out a heavy sigh — slow down, soften your voice, and meet them gently.',
  gaspCue: 'Caller gasped — perk up with genuine, grounded curiosity.',
};

const PERSONA_SIGNATURES: Readonly<Record<string, PersonaAcousticSignature>> = {
  ferni: DEFAULT_SIGNATURE,
  'jordan-taylor': {
    personaId: 'jordan-taylor',
    presenceShelfDb: 1.4,
    warmthShelfDb: 0.2,
    turnGapBiasMs: -35,
    tempoBias: 1.05,
    entrainmentDepth: 0.85,
    laughSmileBoostDb: 1.9,
    laughEmotion: 'excited',
    laughCue: 'Caller laughed — ride the playful momentum with bright kinetic spark.',
    sighCue: 'Caller sighed — pause the checklist energy and check in warmly.',
    gaspCue: 'Caller gasped — match their delight with playful enthusiasm.',
  },
  'peter-john': {
    personaId: 'peter-john',
    presenceShelfDb: 1.0,
    warmthShelfDb: 0.3,
    turnGapBiasMs: -20,
    tempoBias: 1.02,
    entrainmentDepth: 0.65,
    laughSmileBoostDb: 1.6,
    laughEmotion: 'curious',
    laughCue: 'Caller laughed — share a quick, delightfully nerdy follow-up.',
    sighCue: 'Caller sighed — ease off the details and ask what feels heaviest.',
    gaspCue: 'Caller gasped — lean into the discovery with genuine wonder.',
  },
  'alex-chen': {
    personaId: 'alex-chen',
    presenceShelfDb: 1.2,
    warmthShelfDb: 0.8,
    turnGapBiasMs: 0,
    tempoBias: 1.0,
    entrainmentDepth: 0.92,
    laughSmileBoostDb: 1.8,
    laughEmotion: 'affectionate',
    laughCue: 'Caller laughed — glow with warm, expressive shared amusement.',
    sighCue: 'Caller sighed — drop into soft, close-mic empathetic presence.',
    gaspCue: 'Caller gasped — react with vivid, expressive curiosity.',
  },
  'maya-santos': {
    personaId: 'maya-santos',
    presenceShelfDb: 1.1,
    warmthShelfDb: 0.1,
    turnGapBiasMs: -15,
    tempoBias: 1.03,
    entrainmentDepth: 0.68,
    laughSmileBoostDb: 1.5,
    laughEmotion: 'playful',
    laughCue: 'Caller laughed — land a crisp, witty reality check with a grin.',
    sighCue: 'Caller sighed — drop the numbers talk and acknowledge the stress first.',
    gaspCue: 'Caller gasped — jump right in with clear, upbeat focus.',
  },
  'nayan-patel': {
    personaId: 'nayan-patel',
    presenceShelfDb: -0.2,
    warmthShelfDb: 1.7,
    turnGapBiasMs: 90,
    tempoBias: 0.94,
    entrainmentDepth: 0.45,
    laughSmileBoostDb: 1.2,
    laughEmotion: 'content',
    laughCue: 'Caller laughed — let a wry, unhurried comedic beat land before speaking.',
    sighCue: 'Caller sighed — hold calm resonant space; no rush to fix anything.',
    gaspCue: 'Caller gasped — respond with amused, unruffled perspective.',
  },
  'john-bogle': {
    personaId: 'john-bogle',
    presenceShelfDb: 0.2,
    warmthShelfDb: 1.5,
    turnGapBiasMs: 60,
    tempoBias: 0.95,
    entrainmentDepth: 0.4,
    laughSmileBoostDb: 1.3,
    laughEmotion: 'amused',
    laughCue: 'Caller laughed — reply with a seasoned, twinkle-in-the-eye chuckle.',
    sighCue: 'Caller sighed — offer steady, reassuring common-sense calm.',
    gaspCue: 'Caller gasped — stay grounded with dry, avuncular humor.',
  },
  'joel-dickson': {
    personaId: 'joel-dickson',
    presenceShelfDb: 0.6,
    warmthShelfDb: 1.2,
    turnGapBiasMs: 35,
    tempoBias: 0.97,
    entrainmentDepth: 0.55,
    laughSmileBoostDb: 1.4,
    laughEmotion: 'amused',
    laughCue: 'Caller laughed — lean into playful, sharp financial wit.',
    sighCue: 'Caller sighed — simplify the picture and bring calm clarity.',
    gaspCue: 'Caller gasped — lean into the aha moment with crisp curiosity.',
  },
};

export function getPersonaAcousticSignature(personaId?: string): PersonaAcousticSignature {
  if (!personaId) return DEFAULT_SIGNATURE;
  const key = personaId.trim().toLowerCase();
  return PERSONA_SIGNATURES[key] ?? DEFAULT_SIGNATURE;
}

export interface AcousticReflexAction {
  readonly kind: 'laughter' | 'sigh' | 'gasp';
  readonly presenceBoostDb: number;
  readonly warmthBoostDb: number;
  readonly bloomDurationMs: number;
  readonly sonicEmotion: string;
  readonly speedDelta: number;
  readonly cueNote: string;
}

/**
 * Convert a live Rust 50 Hz acoustic scene event into a persona-specific audible & prosodic reflex.
 */
export function evaluateAcousticReflex(
  personaId: string | undefined,
  sceneKind: string | null | undefined,
  confidence: number
): AcousticReflexAction | null {
  if (!sceneKind || confidence < 0.58) return null;
  const sig = getPersonaAcousticSignature(personaId);
  if (sceneKind === 'laughter' || sceneKind === 'laughter_burst') {
    return {
      kind: 'laughter',
      presenceBoostDb: sig.laughSmileBoostDb,
      warmthBoostDb: 0.3,
      bloomDurationMs: 2400,
      sonicEmotion: sig.laughEmotion,
      speedDelta: 0.03,
      cueNote: sig.laughCue,
    };
  }
  if (sceneKind === 'sigh' || sceneKind === 'sniffle_or_cry') {
    return {
      kind: 'sigh',
      presenceBoostDb: -0.4,
      warmthBoostDb: 1.5,
      bloomDurationMs: 3200,
      sonicEmotion: 'sympathetic',
      speedDelta: -0.05,
      cueNote: sig.sighCue,
    };
  }
  if (sceneKind === 'gasp' || sceneKind === 'pre_speech_inhale') {
    return {
      kind: 'gasp',
      presenceBoostDb: 1.2,
      warmthBoostDb: 0.0,
      bloomDurationMs: 1800,
      sonicEmotion: 'curious',
      speedDelta: 0.02,
      cueNote: sig.gaspCue,
    };
  }
  return null;
}

function dbToLinearDelta(db: number): number {
  const clamped = Math.max(-3.0, Math.min(3.5, db));
  return Math.pow(10, clamped / 20) - 1.0;
}

/**
 * Zero-allocation real-time 1st-order dual-shelf DSP filter implementing:
 * - Porch-warmth low-shelf (~220 Hz)
 * - Tartter smile-EQ presence high-shelf (~3.2 kHz)
 * with smooth exponential bloom decay so every persona has an audible, click-free acoustic signature.
 */
export class PersonaAcousticFilter {
  private readonly signature: PersonaAcousticSignature;
  private lpLow = 0;
  private lpHigh = 0;
  private currentPresenceDb: number;
  private currentWarmthDb: number;
  private boostPresenceDb = 0;
  private boostWarmthDb = 0;
  private boostRemainingMs = 0;

  constructor(personaId?: string) {
    this.signature = getPersonaAcousticSignature(personaId);
    this.currentPresenceDb = this.signature.presenceShelfDb;
    this.currentWarmthDb = this.signature.warmthShelfDb;
  }

  getSignature(): PersonaAcousticSignature {
    return this.signature;
  }

  /** Trigger a smooth transient smile-EQ or warmth-EQ bloom (e.g. on caller laughter or sigh). */
  triggerReflexBloom(presenceBoostDb: number, warmthBoostDb: number, durationMs: number): void {
    this.boostPresenceDb = Math.max(-2.5, Math.min(2.5, presenceBoostDb));
    this.boostWarmthDb = Math.max(-2.5, Math.min(2.5, warmthBoostDb));
    this.boostRemainingMs = Math.max(0, durationMs);
  }

  /** Process mono or interleaved PCM samples in-place without changing frame length or timing. */
  processInPlace(samples: Int16Array, sampleRate: number, channels: number): void {
    if (samples.length === 0 || sampleRate <= 0) return;
    const ch = Math.max(1, channels);
    const frameCount = Math.floor(samples.length / ch);
    const frameMs = (frameCount * 1000) / sampleRate;

    const targetPresence =
      this.signature.presenceShelfDb + (this.boostRemainingMs > 0 ? this.boostPresenceDb : 0);
    const targetWarmth =
      this.signature.warmthShelfDb + (this.boostRemainingMs > 0 ? this.boostWarmthDb : 0);
    if (this.boostRemainingMs > 0) {
      this.boostRemainingMs = Math.max(0, this.boostRemainingMs - frameMs);
    }

    // Smooth per-frame parameter glide (~60 ms time constant)
    const alphaParam = Math.min(1, frameMs / 60);
    this.currentPresenceDb += (targetPresence - this.currentPresenceDb) * alphaParam;
    this.currentWarmthDb += (targetWarmth - this.currentWarmthDb) * alphaParam;

    const kLow = dbToLinearDelta(this.currentWarmthDb);
    const kHigh = dbToLinearDelta(this.currentPresenceDb);
    if (Math.abs(kLow) < 1e-3 && Math.abs(kHigh) < 1e-3) return;

    // 1st-order one-pole split frequencies: 220 Hz (warmth) and 3200 Hz (smile presence)
    const aLow = 1 - Math.exp((-2 * Math.PI * 220) / sampleRate);
    const aHigh = 1 - Math.exp((-2 * Math.PI * 3200) / sampleRate);

    for (let s = 0; s < frameCount; s++) {
      const baseIdx = s * ch;
      const x = (samples[baseIdx] ?? 0) / 32768;
      this.lpLow += aLow * (x - this.lpLow);
      this.lpHigh += aHigh * (x - this.lpHigh);
      const hiBand = x - this.lpHigh;
      const y = x + kLow * this.lpLow + kHigh * hiBand;
      const clamped = Math.max(-1, Math.min(1, y));
      const outSample = Math.round(clamped * 32767);
      for (let c = 0; c < ch; c++) {
        samples[baseIdx + c] = outSample;
      }
    }
  }
}
