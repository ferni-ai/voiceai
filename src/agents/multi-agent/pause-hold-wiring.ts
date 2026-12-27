/**
 * PAUSE_HOLD on a call: a reply to a turn ink ended hesitantly waits out the pause
 * (speech/output-control/pause-hold.ts). It stands down when LiveKit's end-of-turn model
 * decides alone (turn-detector-sole.ts). A phone (SIP) caller's hold follows
 * PAUSE_HOLD_PHONE_CAP.
 *
 * @module agents/multi-agent/pause-hold-wiring
 */

import { getSessionHumanAudioPlane } from './self-voice-gate/session-gate.js';

export interface PauseHoldInput {
  session: unknown;
  sessionId: string;
  cleanupFunctions: Array<() => void>;
  /** A phone (SIP) caller; undefined when not known. */
  phone?: boolean;
}

/**
 * Ask the session's Rust VAP + acoustic perception plane whether the caller's prosody
 * clearly signals turn completion (no trailing inhale, not AirPods tilt_thinking, and
 * confident VAP pShift or terminal falling pitch / lengthening). Returns false when flags are off.
 */
function acousticTurnCompleteFor(session: unknown): boolean {
  if (typeof session !== 'object' || session === null) return false;
  const plane = getSessionHumanAudioPlane(session);
  if (!plane || (!plane.flags.rustVapProjection && !plane.flags.rustAcousticEot)) return false;
  const rep = plane.perception?.getLatestReport() ?? null;
  if (rep?.hasTrailingInhale) return false;
  const tuning = plane.telemetry.getCurrentTuning();
  if (plane.flags.airpodsHeadMotion && tuning.headGesture === 'tilt_thinking') return false;
  const vap = plane.vap?.getLatestProjection() ?? null;
  if (vap && (vap.speculativeTrigger || (vap.pShift >= 0.52 && vap.pShift > vap.pHold))) {
    return true;
  }
  if (
    rep &&
    rep.silenceMs >= 160 &&
    (rep.terminalF0SlopeHzPerS <= -35 ||
      rep.energyTrendDbPerS <= -10 ||
      rep.finalSyllableLengthening >= 1.25)
  ) {
    return true;
  }
  return false;
}

/** Install the session's pause hold, or the first-audio false-start guard when pause hold is off/stood down. */
export async function installPauseHold(input: PauseHoldInput): Promise<void> {
  const { attachFalseStartGuard } = await import('../../speech/output-control/index.js');
  const { attachPauseHold } = await import('../../speech/output-control/pause-hold.js');
  const { holdsStandDown } = await import('../shared/turn-detector-sole.js');
  const detach = holdsStandDown(input.session)
    ? null
    : attachPauseHold(input.session as never, input.sessionId, process.env, input.phone, () =>
        acousticTurnCompleteFor(input.session)
      );
  if (detach) {
    input.cleanupFunctions.push(detach);
  } else {
    input.cleanupFunctions.push(
      attachFalseStartGuard(input.session as never, input.sessionId, { phone: input.phone })
    );
  }
}
