/**
 * Per-session lock-free echo suppression state shared between `session-gate.ts` (Rust SubbandAec)
 * and `stt-chain.ts` (inline silence gating before LiveKit STT).
 *
 * Only active during confirmed single-talk echo (`agentAudible && wouldSuppress && !isDoubleTalk`)
 * with a tight 80 ms freshness TTL so genuine caller double-talk always passes through untouched.
 *
 * @module agents/shared/echo-suppression-state
 */

const ECHO_SUPPRESS_TTL_MS = 80;
const suppressedAtBySession = new WeakMap<object, number>();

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

/** Clear echo suppression state on session cleanup. */
export function clearEchoSuppression(session: object | undefined): void {
  if (session) suppressedAtBySession.delete(session);
}
