/**
 * A clip heard before the reply reports when it reaches the wire, so the TURN_RECEIPT counts it:
 * an opening clip ("Mm") as 'openerAudio', a tool acknowledgement ("Sure.", "Let me look.") as
 * 'ackClip' (turn-timing.ts). Both count toward firstAnyAudioMs; only 'ackClip' fills
 * audio.ackClipMs. Until 2026-12-28 the ack reported as an opener, so every receipt had
 * ackClipMs null even when the ack played (prod and dev logs, Dec 25-28).
 *
 * @module agents/multi-agent/clip-heard
 */
import { noteTurnTiming } from '../../speech/output-control/turn-timing.js';

export type HeardClipKind = 'openerAudio' | 'ackClip';

/** Passes `played` through, and reports it as `kind` when it played. */
export function clipHeard(
  sessionId: string,
  wireDelayMs: () => number
): (played: boolean, kind?: HeardClipKind) => boolean {
  return (played, kind = 'openerAudio') => {
    if (played) noteTurnTiming(sessionId, kind, wireDelayMs());
    return played;
  };
}
