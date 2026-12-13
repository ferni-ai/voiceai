/**
 * Audio-Direct Multimodal Turn Input for Gemini Flash (`AUDIO_DIRECT_TURN`, off by default).
 *
 * Keeps Ferni's full tool calling, memory, and honesty guards intact while removing the
 * lossy text-only bottleneck on turns where tone carries the real meaning:
 * - Maintains a bounded 16 kHz mono Int16 ring buffer (default 6 s max, ~192 KB)
 * - Decides deterministically whether to attach the trailing turn's raw WAV clip alongside
 *   Ink-2's transcript (`shouldAttachAudioToTurn`):
 *   - High vocal tremor / breathiness / paralinguistic event (sigh, sob, nervous laugh, sniffle)
 *   - Acoustic-vs-text ambiguity (short emotionally loaded replies: "I'm fine", "whatever",
 *     "sure", "okay", "nothing", "I guess", "yeah right")
 *   - Explicit `mode: 'always'` override
 * - Encodes a minimal 44-byte-header PCM WAV buffer -> Gemini `inlineData` multimodal part
 *   (`{ mimeType: 'audio/wav', data: base64 }`) with zero external dependencies.
 *
 * @module agents/multi-agent/audio-direct-turn
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import type { AcousticSceneCue } from '../../speech/turn-taking/index.js';

export function audioDirectTurnOn(env: Env = process.env): boolean {
  return flagOn('AUDIO_DIRECT_TURN', env);
}

export interface AudioDirectTriggerInput {
  readonly transcript: string;
  readonly breathiness?: number;
  readonly f0TremorDepth?: number;
  readonly sceneEvent?: AcousticSceneCue['kind'] | null;
  readonly voiceMismatch?: boolean;
  readonly mode?: 'selective' | 'always';
}

export interface AudioDirectTriggerDecision {
  readonly shouldAttach: boolean;
  readonly reason: string;
}

export interface GeminiInlineAudioPart {
  readonly inlineData: {
    readonly mimeType: 'audio/wav';
    readonly data: string;
  };
  readonly durationMs: number;
  readonly sampleRate: number;
  readonly reason: string;
}

const AMBIGUOUS_TONE_PHRASES =
  /^(?:i'?m\s+fine|i\s+am\s+fine|fine|whatever|sure|okay|ok|nothing|i\s+guess|yeah\s+right|no\s+big\s+deal|it'?s\s+fine|all\s+good|never\s*mind|don'?t\s+worry(?:\s+about\s+it)?)[.!?,\s]*$/i;

const HIGH_AFFECT_SCENE_EVENTS = new Set<AcousticSceneCue['kind']>([
  'laughter_burst',
  'sniffle_or_cry',
]);

/** Decide whether attaching raw turn audio to Gemini adds real paralinguistic understanding. */
export function shouldAttachAudioToTurn(
  input: AudioDirectTriggerInput
): AudioDirectTriggerDecision {
  if (input.mode === 'always') {
    return { shouldAttach: true, reason: 'mode_always' };
  }
  if (input.voiceMismatch) {
    return { shouldAttach: true, reason: 'voice_words_mismatch' };
  }
  if (input.sceneEvent && HIGH_AFFECT_SCENE_EVENTS.has(input.sceneEvent)) {
    return { shouldAttach: true, reason: `scene_${input.sceneEvent}` };
  }
  if (typeof input.f0TremorDepth === 'number' && input.f0TremorDepth >= 0.045) {
    return { shouldAttach: true, reason: 'elevated_f0_tremor' };
  }
  if (typeof input.breathiness === 'number' && input.breathiness >= 0.45) {
    return { shouldAttach: true, reason: 'elevated_breathiness' };
  }
  const trimmed = input.transcript.trim();
  if (trimmed.length > 0 && AMBIGUOUS_TONE_PHRASES.test(trimmed)) {
    return { shouldAttach: true, reason: 'tone_ambiguous_short_reply' };
  }
  return { shouldAttach: false, reason: 'transcript_sufficient' };
}

/** Encode 16-bit mono signed PCM into a standard 44-byte-header WAV Uint8Array. */
export function encodePcm16ToWav(pcm: Int16Array, sampleRate = 16_000): Uint8Array {
  const dataBytes = pcm.length * 2;
  const buf = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buf);
  const writeStr = (off: number, str: string): void => {
    for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM fmt chunk size
  view.setUint16(20, 1, true); // linear PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);

  for (let i = 0; i < pcm.length; i++) {
    view.setInt16(44 + i * 2, pcm[i] ?? 0, true);
  }
  return new Uint8Array(buf);
}

/**
 * Bounded per-session rolling 16 kHz PCM ring buffer for selective audio-direct Gemini turns.
 * Never persists raw audio to disk; automatically overwritten after `maxDurationMs` (default 6 s).
 */
export class AudioDirectTurnBuffer {
  private readonly sampleRate: number;
  private readonly capacity: number;
  private readonly ring: Int16Array;
  private writePos = 0;
  private filled = 0;
  private lastSceneEvent: AcousticSceneCue['kind'] | null = null;

  constructor(options: { sampleRate?: number; maxDurationMs?: number } = {}) {
    this.sampleRate = Math.max(8_000, options.sampleRate ?? 16_000);
    const maxMs = Math.min(12_000, Math.max(1_000, options.maxDurationMs ?? 6_000));
    this.capacity = Math.round((this.sampleRate * maxMs) / 1000);
    this.ring = new Int16Array(this.capacity);
  }

  /** Push echo-cleaned caller PCM samples into the bounded rolling ring. */
  pushSamples(samples: Int16Array, sceneEvent?: AcousticSceneCue['kind'] | null): void {
    if (sceneEvent && HIGH_AFFECT_SCENE_EVENTS.has(sceneEvent)) {
      this.lastSceneEvent = sceneEvent;
    }
    if (samples.length === 0) return;
    if (samples.length >= this.capacity) {
      this.ring.set(samples.subarray(samples.length - this.capacity), 0);
      this.writePos = 0;
      this.filled = this.capacity;
      return;
    }
    const firstPart = Math.min(samples.length, this.capacity - this.writePos);
    this.ring.set(samples.subarray(0, firstPart), this.writePos);
    const rem = samples.length - firstPart;
    if (rem > 0) {
      this.ring.set(samples.subarray(firstPart), 0);
    }
    this.writePos = (this.writePos + samples.length) % this.capacity;
    this.filled = Math.min(this.capacity, this.filled + samples.length);
  }

  /** Extract the chronological trailing PCM samples (up to `maxMs`). */
  snapshotPcm(maxMs?: number): Int16Array {
    if (this.filled === 0) return new Int16Array(0);
    const want =
      maxMs !== undefined
        ? Math.min(this.filled, Math.round((this.sampleRate * maxMs) / 1000))
        : this.filled;
    const out = new Int16Array(want);
    const start = (this.writePos - want + this.capacity) % this.capacity;
    const firstPart = Math.min(want, this.capacity - start);
    out.set(this.ring.subarray(start, start + firstPart), 0);
    if (want > firstPart) {
      out.set(this.ring.subarray(0, want - firstPart), firstPart);
    }
    return out;
  }

  /**
   * Build a Gemini Flash multimodal `inlineData` WAV part if the selective trigger fires
   * and at least 200 ms of audio is buffered; returns `null` otherwise.
   */
  maybeBuildGeminiAudioPart(input: AudioDirectTriggerInput): GeminiInlineAudioPart | null {
    const decision = shouldAttachAudioToTurn({
      ...input,
      sceneEvent: input.sceneEvent ?? this.lastSceneEvent,
    });
    if (!decision.shouldAttach) return null;

    const pcm = this.snapshotPcm();
    const durationMs = Math.round((pcm.length * 1000) / this.sampleRate);
    if (durationMs < 200) return null;

    const wav = encodePcm16ToWav(pcm, this.sampleRate);
    const data = Buffer.from(wav.buffer, wav.byteOffset, wav.byteLength).toString('base64');
    return {
      inlineData: { mimeType: 'audio/wav', data },
      durationMs,
      sampleRate: this.sampleRate,
      reason: decision.reason,
    };
  }

  resetTurn(): void {
    this.writePos = 0;
    this.filled = 0;
    this.lastSceneEvent = null;
  }

  get bufferedMs(): number {
    return Math.round((this.filled * 1000) / this.sampleRate);
  }
}
