/**
 * Whisper proximity-warmth EQ: pure PCM16 biquad filter for conspiratorial
 * whisper spans on Pro Voice Clones and stock voices.
 *
 * Chain per mono sample (transposed direct form II, zero module state):
 *   1. Low-shelf +2.5 dB @ 180 Hz (S = 1.0) — close-mic proximity warmth
 *   2. High-shelf -3.0 dB @ 3.5 kHz (S = 1.0) — presence / sibilance roll-off
 *   3. Gentle soft-clip intimacy — unity small-signal gain, strict (-0.98, 0.98) bound
 *
 * Strictly gated behind EXPRESSIVE_REGISTERS=on, register === 'conspiratorial_whisper',
 * and fail-closed `quirksAllowed()`. Bit-for-bit passthrough when disabled.
 *
 * @module agents/shared/performance/whisper-proximity-eq
 */

import { flagOn, type Env } from '../../../config/env-flag.js';
import { quirksAllowed, type PlayfulGateSnapshot } from '../../../utils/playful-gate.js';

const DEFAULT_SAMPLE_RATE = 24_000;
const LOW_SHELF_HZ = 180;
const LOW_SHELF_DB = 2.5;
const PRESENCE_ROLLOFF_HZ = 3500;
const PRESENCE_ROLLOFF_DB = -3.0;
const SHELF_SLOPE = 1.0;
const SOFT_CLIP_CEILING = 0.98;
const DENORMAL_FLOOR = 1e-20;
const INT16_SCALE = 32768;
const INT16_MAX = 32767;
const INT16_MIN = -32768;
const CONSPIRATORIAL_WHISPER = 'conspiratorial_whisper';

export interface WhisperProximityOptions {
  /** Active expressive vocal register (only `'conspiratorial_whisper'` enables EQ). */
  register?: string;
  /** Fail-closed playfulness gate snapshot (utils/playful-gate.ts). */
  playfulGate?: PlayfulGateSnapshot | null;
  /** Optional env override for EXPRESSIVE_REGISTERS flag checks (defaults to process.env). */
  env?: Env;
}

/**
 * Gate predicate for whisper proximity EQ.
 * Returns true ONLY when EXPRESSIVE_REGISTERS=on, register is
 * `'conspiratorial_whisper'`, and `quirksAllowed()` passes.
 */
export function shouldApplyWhisperProximityEq(opts: WhisperProximityOptions | undefined): boolean {
  if (!opts) return false;
  if (!flagOn('EXPRESSIVE_REGISTERS', opts.env)) return false;
  if (opts.register !== CONSPIRATORIAL_WHISPER) return false;
  return quirksAllowed(opts.playfulGate);
}

type ShelfKind = 'lowshelf' | 'highshelf';

/** RBJ Audio EQ Cookbook shelf biquad, transposed direct form II, denormal-safe. */
class ShelfBiquad {
  private readonly b0: number;
  private readonly b1: number;
  private readonly b2: number;
  private readonly a1: number;
  private readonly a2: number;
  private z1 = 0;
  private z2 = 0;

  constructor(kind: ShelfKind, sampleRate: number, freqHz: number, gainDb: number, slope: number) {
    const fc = Math.max(10, Math.min(freqHz, sampleRate * 0.45));
    const w0 = (2 * Math.PI * fc) / sampleRate;
    const cos = Math.cos(w0);
    const sin = Math.sin(w0);
    const aAmp = 10 ** (gainDb / 40);
    const alpha = (sin / 2) * Math.sqrt(Math.max(0, (aAmp + 1 / aAmp) * (1 / slope - 1) + 2));
    const twoSqrtAAlpha = 2 * Math.sqrt(aAmp) * alpha;
    const aPlus = aAmp + 1;
    const aMinus = aAmp - 1;

    let b0: number;
    let b1: number;
    let b2: number;
    let a0: number;
    let a1: number;
    let a2: number;

    if (kind === 'lowshelf') {
      b0 = aAmp * (aPlus - aMinus * cos + twoSqrtAAlpha);
      b1 = 2 * aAmp * (aMinus - aPlus * cos);
      b2 = aAmp * (aPlus - aMinus * cos - twoSqrtAAlpha);
      a0 = aPlus + aMinus * cos + twoSqrtAAlpha;
      a1 = -2 * (aMinus + aPlus * cos);
      a2 = aPlus + aMinus * cos - twoSqrtAAlpha;
    } else {
      b0 = aAmp * (aPlus + aMinus * cos + twoSqrtAAlpha);
      b1 = -2 * aAmp * (aMinus + aPlus * cos);
      b2 = aAmp * (aPlus + aMinus * cos - twoSqrtAAlpha);
      a0 = aPlus - aMinus * cos + twoSqrtAAlpha;
      a1 = 2 * (aMinus - aPlus * cos);
      a2 = aPlus - aMinus * cos - twoSqrtAAlpha;
    }

    const invA0 = Number.isFinite(a0) && Math.abs(a0) > 1e-12 ? 1 / a0 : 1;
    this.b0 = b0 * invA0;
    this.b1 = b1 * invA0;
    this.b2 = b2 * invA0;
    this.a1 = a1 * invA0;
    this.a2 = a2 * invA0;
  }

  step(input: number): number {
    const x = Number.isFinite(input) ? input : 0;
    const y = this.b0 * x + this.z1;
    let nextZ1 = this.b1 * x - this.a1 * y + this.z2;
    let nextZ2 = this.b2 * x - this.a2 * y;
    if (!Number.isFinite(nextZ1) || Math.abs(nextZ1) < DENORMAL_FLOOR) nextZ1 = 0;
    if (!Number.isFinite(nextZ2) || Math.abs(nextZ2) < DENORMAL_FLOOR) nextZ2 = 0;
    this.z1 = nextZ1;
    this.z2 = nextZ2;
    return Number.isFinite(y) ? y : 0;
  }

  reset(): void {
    this.z1 = 0;
    this.z2 = 0;
  }
}

function sanitizeSampleRate(sampleRate: number): number {
  if (typeof sampleRate !== 'number' || !Number.isFinite(sampleRate) || sampleRate <= 0) {
    return DEFAULT_SAMPLE_RATE;
  }
  return Math.max(4000, Math.min(192_000, Math.round(sampleRate)));
}

/**
 * Gentle soft-clip intimacy: exact unity small-signal slope (`dy/dx = 1` at 0),
 * smooth warm saturation on peaks, strictly bounded in `(-0.98, 0.98)`.
 */
function softClipIntimacy(x: number): number {
  if (!Number.isFinite(x) || x === 0) return 0;
  return SOFT_CLIP_CEILING * Math.tanh(x / SOFT_CLIP_CEILING);
}

/**
 * Stateful per-stream PCM16 whisper proximity-warmth EQ.
 * Instantiate one per mono audio stream; zero module-level mutable state.
 */
export class WhisperProximityEq {
  readonly sampleRate: number;
  private readonly lowShelf: ShelfBiquad;
  private readonly presenceRollOff: ShelfBiquad;

  constructor(sampleRate: number = DEFAULT_SAMPLE_RATE) {
    this.sampleRate = sanitizeSampleRate(sampleRate);
    this.lowShelf = new ShelfBiquad(
      'lowshelf',
      this.sampleRate,
      LOW_SHELF_HZ,
      LOW_SHELF_DB,
      SHELF_SLOPE
    );
    this.presenceRollOff = new ShelfBiquad(
      'highshelf',
      this.sampleRate,
      PRESENCE_ROLLOFF_HZ,
      PRESENCE_ROLLOFF_DB,
      SHELF_SLOPE
    );
  }

  /** Process one normalized float sample (`[-1, 1]`). */
  processSample(x: number): number {
    const warmed = this.lowShelf.step(x);
    const softened = this.presenceRollOff.step(warmed);
    return softClipIntimacy(softened);
  }

  /** Process one mono PCM16 frame, returning a newly allocated Int16Array of equal length. */
  processPcm16(input: Int16Array): Int16Array {
    const n = input.length;
    const out = new Int16Array(n);
    for (let i = 0; i < n; i++) {
      const y = this.processSample(input[i] / INT16_SCALE);
      const scaled = Math.round(y * INT16_MAX);
      out[i] = scaled > INT16_MAX ? INT16_MAX : scaled < INT16_MIN ? INT16_MIN : scaled;
    }
    return out;
  }

  /** Clear biquad delay lines for a fresh utterance. */
  reset(): void {
    this.lowShelf.reset();
    this.presenceRollOff.reset();
  }
}
