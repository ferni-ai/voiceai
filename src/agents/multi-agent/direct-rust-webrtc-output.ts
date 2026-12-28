/**
 * Direct Rust WebRTC Output Transport Bridge (`DIRECT_RUST_WEBRTC_OUTPUT`).
 *
 * Pairs with `apps/rust-media-plane/src/livekit_transport.rs` (`DirectWebRtcTransport`):
 * 1. Bounds LiveKit's `rtc.AudioSource` output buffer to 80 ms when `OUTPUT_QUEUE_MS` is unset,
 *    eliminating ~170 ms of post-TTS buffering on live calls.
 * 2. Synchronously captures `@livekit/rtc-node` `AudioSource.queuedDuration` (ms) BEFORE calling
 *    `clearQueue()` (which invokes `releaseWaiter()` and zeroes `queuedDuration`), then commits
 *    exact `deliveredMs = Math.max(0, emittedPlaybackMs - flushedQueuedMs)` to
 *    `DeliveredBoundaryLedger` so unheard buffered audio never leaks into canonical history.
 *
 * @module agents/multi-agent/direct-rust-webrtc-output
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import {
  taste2BoundaryTruncationOn,
  type DeliveredBoundaryLedger,
  type DeliveredTruncationResult,
} from '../../speech/turn-taking/index.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'DirectRustWebRtcOutput' });

/** Default bounded WebRTC output queue depth in ms when `DIRECT_RUST_WEBRTC_OUTPUT=on`. */
const DIRECT_RUST_OUTPUT_QUEUE_MS = 80;
/** Tighter duplex output queue cap (4 x 10 ms frames) when paired with `DUPLEX_FAST_YIELD=on`. */
const DIRECT_RUST_DUPLEX_OUTPUT_QUEUE_MS = 40;

export interface DirectClearableAudioSource {
  readonly queuedDuration?: number;
  clearQueue?: () => void;
}

export interface DirectWebRtcFlushReceipt {
  readonly flushed: boolean;
  readonly flushedQueuedMs: number;
}

export interface HardFlushBoundaryCommitParams {
  readonly audioSource: DirectClearableAudioSource | undefined;
  readonly ledger: DeliveredBoundaryLedger | undefined;
  readonly replyId?: string;
  readonly emittedPlaybackMs?: number;
  readonly preFlushQueuedMs?: number;
  readonly sessionId?: string;
  readonly env?: Env;
}

export interface HardFlushBoundaryCommitResult {
  readonly flushed: boolean;
  readonly flushedQueuedMs: number;
  readonly deliveredMs: number;
  readonly truncation?: DeliveredTruncationResult;
  readonly unheardWordCount: number;
}

function sanitizeNonNegativeMs(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

function readQueuedDurationMs(audioSource: DirectClearableAudioSource | undefined): number {
  if (!audioSource) return 0;
  try {
    return sanitizeNonNegativeMs(audioSource.queuedDuration);
  } catch {
    return 0;
  }
}

/** Whether the 80 ms bounded direct Rust WebRTC output path is enabled (off by default). */
export function directRustWebRtcOutputOn(env: Env = process.env): boolean {
  return flagOn('DIRECT_RUST_WEBRTC_OUTPUT', env);
}

/**
 * Resolve room audio output queue size in ms:
 * - When both `DIRECT_RUST_WEBRTC_OUTPUT=on` and `DUPLEX_FAST_YIELD=on`, caps the outbound queue
 *   at 40 ms (4 x 10 ms WebRTC frames) so barge-in flush and first-audio delivery shave ~40 ms.
 * - Otherwise explicit `OUTPUT_QUEUE_MS` always wins; unset returns `80` under `DIRECT_RUST_WEBRTC_OUTPUT=on`.
 */
export function resolveDirectOutputQueueMs(
  explicitQueueMs: number | undefined,
  env: Env = process.env
): number | undefined {
  const directOn = directRustWebRtcOutputOn(env);
  if (directOn && flagOn('DUPLEX_FAST_YIELD', env)) {
    return explicitQueueMs !== undefined
      ? Math.min(explicitQueueMs, DIRECT_RUST_DUPLEX_OUTPUT_QUEUE_MS)
      : DIRECT_RUST_DUPLEX_OUTPUT_QUEUE_MS;
  }
  if (explicitQueueMs !== undefined) return explicitQueueMs;
  return directOn ? DIRECT_RUST_OUTPUT_QUEUE_MS : undefined;
}

/**
 * Synchronously capture `@livekit/rtc-node` `AudioSource.queuedDuration` (in ms) BEFORE calling
 * `clearQueue()`. Clamps non-finite/negative/missing values to `0` and safely handles throws.
 */
export function flushDirectWebRtcSourceWithReceipt(
  audioSource: DirectClearableAudioSource | undefined,
  env: Env = process.env
): DirectWebRtcFlushReceipt {
  if (!directRustWebRtcOutputOn(env) || typeof audioSource?.clearQueue !== 'function') {
    return { flushed: false, flushedQueuedMs: 0 };
  }
  const flushedQueuedMs = readQueuedDurationMs(audioSource);
  try {
    audioSource.clearQueue();
  } catch (error: unknown) {
    log.warn({ error: String(error) }, 'DIRECT_WEBRTC_FLUSH_FAILED');
    return { flushed: false, flushedQueuedMs: 0 };
  }
  return { flushed: true, flushedQueuedMs };
}

/**
 * Unconditionally flush `rtc.AudioSource` when `DIRECT_RUST_WEBRTC_OUTPUT=on`.
 * Returns `true` when `clearQueue()` was invoked synchronously.
 */
export function flushDirectWebRtcSource(
  audioSource: DirectClearableAudioSource | undefined,
  env: Env = process.env
): boolean {
  return flushDirectWebRtcSourceWithReceipt(audioSource, env).flushed;
}

/**
 * Compute exact audio duration (ms) delivered to the caller's ear prior to hard-flush:
 * `Math.max(0, emittedPlaybackMs - flushedQueuedMs)` with NaN/Infinity/negative guards.
 */
export function computeHardFlushDeliveredMs(
  emittedPlaybackMs: number,
  flushedQueuedMs: number
): number {
  const safeEmitted = sanitizeNonNegativeMs(emittedPlaybackMs);
  const safeFlushed = sanitizeNonNegativeMs(flushedQueuedMs);
  return Math.max(0, Math.round(safeEmitted - safeFlushed));
}

function unheardWordsOf(truncation: DeliveredTruncationResult | undefined): number {
  return truncation ? Math.max(0, truncation.totalWordCount - truncation.deliveredWordCount) : 0;
}

/**
 * Flush `rtc.AudioSource` and immediately commit the flush-adjusted `deliveredMs` into
 * `DeliveredBoundaryLedger.recordInterruptBoundary(replyId, deliveredMs)` when
 * `TASTE2_BOUNDARY_TRUNCATION=on`. First-pin-wins: if `replyId` already has a pinned boundary,
 * preserves it without overwriting or logging a duplicate boundary event. Zero PII in logs.
 */
export function commitHardFlushBoundary(
  params: HardFlushBoundaryCommitParams
): HardFlushBoundaryCommitResult {
  const env = params.env ?? process.env;
  const receipt = flushDirectWebRtcSourceWithReceipt(params.audioSource, env);
  const flushedQueuedMs = receipt.flushed
    ? Math.max(receipt.flushedQueuedMs, sanitizeNonNegativeMs(params.preFlushQueuedMs))
    : 0;
  const replyId = params.replyId ?? params.ledger?.latestReplyId();
  const rawEmitted =
    params.emittedPlaybackMs ?? (replyId ? params.ledger?.emittedPlaybackMs(replyId) : undefined);
  const emittedMs = sanitizeNonNegativeMs(rawEmitted);
  const deliveredMs = computeHardFlushDeliveredMs(emittedMs, flushedQueuedMs);

  if (!receipt.flushed || !taste2BoundaryTruncationOn(env) || !params.ledger || !replyId) {
    return { flushed: receipt.flushed, flushedQueuedMs, deliveredMs, unheardWordCount: 0 };
  }

  const existingPin = params.ledger.pinnedBoundaryMs(replyId);
  if (existingPin !== undefined) {
    const truncation = params.ledger.recordInterruptBoundary(replyId, existingPin);
    return {
      flushed: true,
      flushedQueuedMs,
      deliveredMs: existingPin,
      truncation,
      unheardWordCount: unheardWordsOf(truncation),
    };
  }

  const truncation = params.ledger.recordInterruptBoundary(replyId, deliveredMs);
  const unheardWordCount = unheardWordsOf(truncation);
  if (truncation) {
    log.info(
      {
        sessionId: params.sessionId,
        replyId,
        emittedPlaybackMs: Math.round(emittedMs),
        flushedQueuedMs: Math.round(flushedQueuedMs),
        deliveredMs,
        deliveredWordCount: truncation.deliveredWordCount,
        totalWordCount: truncation.totalWordCount,
        unheardWordCount,
        truncatedMidWord: truncation.truncatedMidWord,
      },
      'DIRECT_WEBRTC_HARD_FLUSH_BOUNDARY'
    );
  }
  return { flushed: true, flushedQueuedMs, deliveredMs, truncation, unheardWordCount };
}
