/**
 * Direct Rust WebRTC Output Transport Bridge (`DIRECT_RUST_WEBRTC_OUTPUT`).
 *
 * Pairs with `apps/rust-media-plane/src/livekit_transport.rs` (`DirectWebRtcTransport`):
 * 1. Bounds LiveKit's `rtc.AudioSource` output buffer to 80 ms when `OUTPUT_QUEUE_MS` is unset,
 *    eliminating ~170 ms of post-TTS buffering on live calls.
 * 2. Synchronously clears the underlying `rtc.AudioSource` FFI queue on hard-cut barge-in even
 *    if JS-side `queuedDuration` lags behind in-flight Rust PCM frames.
 *
 * @module agents/multi-agent/direct-rust-webrtc-output
 */

import { flagOn, type Env } from '../../config/env-flag.js';

/** Default bounded WebRTC output queue depth in ms when `DIRECT_RUST_WEBRTC_OUTPUT=on`. */
const DIRECT_RUST_OUTPUT_QUEUE_MS = 80;

export interface DirectClearableAudioSource {
  readonly queuedDuration?: number;
  clearQueue?: () => void;
}

/** Whether the 80 ms bounded direct Rust WebRTC output path is enabled (off by default). */
export function directRustWebRtcOutputOn(env: Env = process.env): boolean {
  return flagOn('DIRECT_RUST_WEBRTC_OUTPUT', env);
}

/**
 * Resolve room audio output queue size in ms:
 * explicit `OUTPUT_QUEUE_MS` always wins; otherwise returns `80` when `DIRECT_RUST_WEBRTC_OUTPUT=on`.
 */
export function resolveDirectOutputQueueMs(
  explicitQueueMs: number | undefined,
  env: Env = process.env
): number | undefined {
  if (explicitQueueMs !== undefined) return explicitQueueMs;
  return directRustWebRtcOutputOn(env) ? DIRECT_RUST_OUTPUT_QUEUE_MS : undefined;
}

/**
 * Unconditionally flush `rtc.AudioSource` when `DIRECT_RUST_WEBRTC_OUTPUT=on`.
 * Returns `true` when `clearQueue()` was invoked synchronously.
 */
export function flushDirectWebRtcSource(
  audioSource: DirectClearableAudioSource | undefined,
  env: Env = process.env
): boolean {
  if (!directRustWebRtcOutputOn(env) || typeof audioSource?.clearQueue !== 'function') {
    return false;
  }
  audioSource.clearQueue();
  return true;
}
