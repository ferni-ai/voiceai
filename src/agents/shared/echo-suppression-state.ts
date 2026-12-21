/**
 * Per-session lock-free echo suppression state shared between `session-gate.ts` (Rust SubbandAec)
 * and `stt-chain.ts` (inline silence gating before LiveKit STT).
 *
 * Only active during confirmed single-talk echo (`agentAudible && wouldSuppress && !isDoubleTalk`)
 * with a tight 80 ms freshness TTL so genuine caller double-talk always passes through untouched.
 *
 * @module agents/shared/echo-suppression-state
 */

import type { AudioFrame } from '@livekit/rtc-node';
import { flagOn, type Env } from '../../config/env-flag.js';

const ECHO_SUPPRESS_TTL_MS = 80;
const suppressedAtBySession = new WeakMap<object, number>();
const preWave2TapBySession = new WeakMap<object, (frame: AudioFrame) => void>();
const wave2ActiveSessions = new WeakSet<object>();

/** True when inline echo gating is enabled for `session` (via `RUST_SUBBAND_AEC=on` or registered tap). */
export function hasEchoGateForSession(
  session: object | undefined,
  env: Env = process.env
): boolean {
  if (!session) return false;
  return (
    flagOn('RUST_SUBBAND_AEC', env) ||
    preWave2TapBySession.has(session) ||
    suppressedAtBySession.has(session)
  );
}

/** Record whether the latest 20 ms mic frame was confirmed single-talk speakerphone echo. */
export function markEchoSuppressed(
  session: object | undefined,
  suppressed: boolean,
  nowMs: number = performance.now()
): void {
  if (!session) return;
  if (suppressed) suppressedAtBySession.set(session, nowMs);
  else suppressedAtBySession.delete(session);
}

/** True while Rust SubbandAec has confirmed single-talk echo within the last 80 ms. */
export function isEchoSuppressedNow(
  session: object | undefined,
  nowMs: number = performance.now()
): boolean {
  if (!session) return false;
  const ts = suppressedAtBySession.get(session);
  if (ts === undefined) return false;
  if (nowMs - ts > ECHO_SUPPRESS_TTL_MS) {
    suppressedAtBySession.delete(session);
    return false;
  }
  return true;
}

/** Register a greeting-time mic tap used by `sttChain` until Wave 2's `micFrameTap` attaches. */
export function registerPreWave2MicTap(
  session: object | undefined,
  tap: (frame: AudioFrame) => void
): void {
  if (session) preWave2TapBySession.set(session, tap);
}

/** Mark that Wave 2's dedicated audio stream is now feeding `micFrameTap` (disables pre-Wave-2 tap). */
export function markWave2MicActive(session: object | undefined): void {
  if (session) wave2ActiveSessions.add(session);
}

/** Feed inbound mic frame during greeting before Wave 2 attaches; no-op once Wave 2 is active. */
export function runPreWave2MicTap(session: object | undefined, frame: AudioFrame): void {
  if (!session || wave2ActiveSessions.has(session)) return;
  preWave2TapBySession.get(session)?.(frame);
}

/** Clear echo suppression state on session cleanup. */
export function clearEchoSuppression(session: object | undefined): void {
  if (!session) return;
  suppressedAtBySession.delete(session);
  preWave2TapBySession.delete(session);
  wave2ActiveSessions.delete(session);
}
