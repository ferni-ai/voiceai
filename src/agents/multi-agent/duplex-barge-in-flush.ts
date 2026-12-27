/**
 * Hardware-Speed Duplex Barge-In Flush (`DUPLEX_FAST_BARGE_IN_FLUSH`).
 *
 * Progressive `-8 dB` -> `-16 dB` reversible ducking preserves backchannel survival, while
 * confirmed interrupts (`>= 460 ms` on non-speakerphone routes) immediately hard-zero
 * `DuplexMixerOutput`, flush LiveKit's outbound buffer, and call `session.interrupt({ force: true })`.
 *
 * @module agents/multi-agent/duplex-barge-in-flush
 */

import { flagOn, type Env } from '../../config/env-flag.js';

function duplexFastBargeInFlushOn(env: Env = process.env): boolean {
  return flagOn('DUPLEX_FAST_BARGE_IN_FLUSH', env);
}

export const FAST_BARGE_IN_THRESHOLDS = {
  /** Confirm threshold when fast flush is enabled (protects 400 ms single-burst backchannels). */
  confirmMs: 460,
  /** Deep reversible duck onset (-18 dB) for sustained overlap prior to cut. */
  deepDuckOnsetMs: 180,
  /** Linear gain for -18 dB deep reversible duck (matches Rust SoftDuckHardFlushController). */
  deepDuckGain: 0.126,
} as const;

export interface DeliveredWordBoundary {
  readonly deliveredText: string;
  readonly unheardText: string;
  readonly ratio: number;
}

/**
 * v27: Exact word-boundary interruption truthfulness — maps Rust/mixer `deliveredMs` onto the
 * spoken text so interrupted replies commit only the words the caller actually heard.
 */
export function computeDeliveredWordBoundary(
  spokenText: string,
  deliveredMs: number,
  totalDurationMs: number
): DeliveredWordBoundary {
  const words = spokenText.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0 || !Number.isFinite(deliveredMs) || deliveredMs <= 0) {
    return { deliveredText: '', unheardText: spokenText.trim(), ratio: 0 };
  }
  const safeTotal = Number.isFinite(totalDurationMs) && totalDurationMs > 0 ? totalDurationMs : 0;
  if (safeTotal === 0 || deliveredMs >= safeTotal) {
    return { deliveredText: words.join(' '), unheardText: '', ratio: 1 };
  }
  const ratio = Math.max(0, Math.min(1, deliveredMs / safeTotal));
  const keptCount = Math.max(1, Math.min(words.length, Math.round(words.length * ratio)));
  return {
    deliveredText: words.slice(0, keptCount).join(' '),
    unheardText: words.slice(keptCount).join(' '),
    ratio,
  };
}

export interface FastFlushMixerLike {
  immediateYieldFlush: (env?: Env) => void;
  setDeepDuck: () => void;
}

export interface FastFlushSessionLike {
  interrupt?: (options?: { force?: boolean }) => unknown;
}

export interface FastFlushResult {
  readonly flushed: boolean;
  readonly interrupted: boolean;
}

/** Resolve interrupt confirmation threshold respecting speakerphone echo safety. */
export function resolveBargeInConfirmMs(
  baseMinConfirmMs: number,
  tuning: { readonly bargeInMinSpeechMs: number; readonly route?: string },
  env: Env = process.env
): number {
  if (!duplexFastBargeInFlushOn(env)) {
    return Math.max(baseMinConfirmMs, tuning.bargeInMinSpeechMs);
  }
  if (tuning.route === 'speakerphone') {
    return Math.max(FAST_BARGE_IN_THRESHOLDS.confirmMs, tuning.bargeInMinSpeechMs);
  }
  return FAST_BARGE_IN_THRESHOLDS.confirmMs;
}

/** Apply deep reversible duck once overlap passes 260 ms under fast-flush mode. */
export function maybeApplyDeepDuck(
  mixer: FastFlushMixerLike | null,
  ducked: boolean,
  speechAccumMs: number,
  env: Env = process.env
): void {
  if (
    ducked &&
    speechAccumMs >= FAST_BARGE_IN_THRESHOLDS.deepDuckOnsetMs &&
    duplexFastBargeInFlushOn(env)
  ) {
    mixer?.setDeepDuck();
  }
}

/** Scale PCM samples in place with linear gain ramp toward `targetGain`, returning updated `currentGain`. */
export function scalePcmWithRamp(params: {
  readonly src: Int16Array;
  readonly out: Int16Array;
  readonly samplesPerCh: number;
  readonly channels: number;
  readonly step: number;
  readonly currentGain: number;
  readonly targetGain: number;
  readonly entGain: number;
}): number {
  let gain = params.currentGain;
  for (let s = 0; s < params.samplesPerCh; s++) {
    if (gain < params.targetGain) gain = Math.min(params.targetGain, gain + params.step);
    else if (gain > params.targetGain) gain = Math.max(params.targetGain, gain - params.step);
    const g = gain * params.entGain;
    for (let c = 0; c < params.channels; c++) {
      const idx = s * params.channels + c;
      params.out[idx] = Math.max(-32768, Math.min(32767, Math.round((params.src[idx] ?? 0) * g)));
    }
  }
  return gain;
}

/**
 * Execute an immediate zero-gain + LiveKit outbound buffer flush + forced session interrupt
 * on confirmed genuine barge-in.
 */
export function executeFastBargeInFlush(
  mixer: FastFlushMixerLike | null,
  session: FastFlushSessionLike,
  env: Env = process.env
): FastFlushResult {
  const fast = duplexFastBargeInFlushOn(env);
  const flushed = Boolean(fast && mixer);
  if (flushed && mixer) {
    mixer.immediateYieldFlush(env);
  }
  try {
    session.interrupt?.(fast ? { force: true } : undefined);
    return { flushed, interrupted: true };
  } catch {
    return { flushed, interrupted: false };
  }
}
