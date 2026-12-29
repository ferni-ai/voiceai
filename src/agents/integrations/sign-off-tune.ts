/**
 * Their tune as he signs off (SIGN_OFF_TUNE=off|shadow|on).
 *
 * With NAMED_TUNE, a caller who catches Ferni whistling names the tune, and
 * it becomes theirs: he whistles it in their quiet stretches (tune-state.ts,
 * voiced-presence.ts). This plays it once more at the very end: after both
 * goodbyes, when the farewell watcher ends the call (call-wrap-up.ts), the
 * named tune plays before the app gets `conversation_end` and plays its own
 * goodbye sound, so the two never overlap. A sign-off that is theirs alone,
 * and that only exists because of the calls before.
 *
 * Only for a caller with a named tune who has not asked him to stop
 * whistling; never on a grave call or one that had a hard moment
 * (presence-heavy.ts), never for a caller who sounds under 18, or while another clip
 * plays; at most MAX_SIGN_OFF_MS of it is waited for, so a long take cannot
 * hold the room open. Off: nothing is registered or played. Shadow: logs
 * SIGN_OFF_TUNE when it would have played, and plays nothing.
 *
 * @module agents/integrations/sign-off-tune
 */

import { flagModeOf, type Env } from '../../config/env-flag.js';
import { namedTuneFor } from '../../services/session/tune-state.js';
import { createLogger } from '../../utils/safe-logger.js';
import { callHadHardMoment, sessionIsGrave } from './presence-heavy.js';
import { tuneAudio } from './presence-tune.js';

const log = createLogger({ module: 'SignOffTune' });

/** The longest sign-off the call's end waits for. */
const MAX_SIGN_OFF_MS = 4_000;

/** What playing the tune needs from the call's voiced presence. */
export interface SignOffPort {
  /** The call's session id, once known (userData.services.sessionId). */
  sessionId: () => string | undefined;
  getTake: (text: string) => ArrayBuffer | null;
  /** Play on the direct track; false when another clip is playing. */
  play: (pcm: ArrayBuffer, label: string) => boolean;
  env: Env;
}

/** Per session: plays the tune and returns how long it lasts (ms), or 0. */
const players = new WeakMap<object, () => number>();

function playTune(session: object, port: SignOffPort): number {
  const mode = flagModeOf('SIGN_OFF_TUNE', port.env);
  const sessionId = port.sessionId();
  const id = namedTuneFor(sessionId, port.env);
  const tune = id ? tuneAudio(id, port.getTake, port.env) : null;
  // Crisis risk or hard news lately (sessionIsGrave), or a hard moment anywhere in the call,
  // a heavy wrap-up read or a caller who sounds under 18 (callHadHardMoment, as the idle sounds).
  if (mode === 'off' || !tune || sessionIsGrave(session) || callHadHardMoment(session)) return 0;
  log.info({ sessionId, mode, tune: tune.label }, 'SIGN_OFF_TUNE');
  if (mode === 'shadow' || !port.play(tune.pcm, tune.label)) return 0;
  return tune.pcm.byteLength / 48; // 24 kHz s16le
}

/** Voiced presence registers the call's player; returns its removal. */
export function attachSignOffTune(session: object, port: SignOffPort): () => void {
  if (flagModeOf('SIGN_OFF_TUNE', port.env) === 'off') return () => undefined;
  players.set(session, () => playTune(session, port));
  return () => void players.delete(session);
}

/**
 * The goodbye playout for the call's end: plays the tune and resolves when it
 * has finished (at most MAX_SIGN_OFF_MS). Undefined when there is nothing to play.
 */
export function signOff(
  session: object | undefined,
  sleep: (ms: number) => Promise<void> = async (ms) =>
    new Promise((resolve) => {
      setTimeout(resolve, ms);
    })
): (() => Promise<void>) | undefined {
  const player = session && players.get(session);
  if (!player) return undefined;
  return async () => {
    const ms = player();
    if (ms > 0) await sleep(Math.min(ms, MAX_SIGN_OFF_MS));
  };
}
