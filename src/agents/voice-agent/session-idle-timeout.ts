/**
 * Idle timeout for a voice session: a gentle check-in after a long silence,
 * then a warm goodbye and a hang-up.
 *
 * On a speakerphone the goodbye's own sound can come back through the mic and
 * read as the caller speaking. So speech after the goodbye only pauses the
 * hang-up: a final transcript that isn't the goodbye heard back cancels it;
 * otherwise the hang-up goes ahead when the wait ends. And after
 * IDLE_TIMEOUT.MAX_IDLE_GOODBYES goodbyes in a row, with no words from the caller
 * between them, the last one hangs up after its line whatever the mic picks up.
 *
 * @module voice-agent/session-idle-timeout
 */

import { diag } from '../../services/diagnostic-logger.js';
import { cueSay, type Cue } from '../../speech/direction/index.js';
import { looksLikeEcho, words } from '../multi-agent/barge-in-fastpath.js';
import { IDLE_TIMEOUT } from '../shared/constants.js';
import { IDLE_CHECKIN_CUE } from './idle-checkin-cue.js';

const IDLE_GOODBYE_CUE: Cue = {
  moment: 'idle_goodbye',
  direction:
    "They've been quiet a long time and you're ending the call for now. Say a short, warm goodbye that makes it easy to come back. No guilt.",
  fallback:
    "Looks like you might be busy. I'll be here whenever you're ready to chat again. Take care!",
  urgency: 'now',
};

export interface IdleTimeoutDeps {
  sessionId: string;
  /** Ends the call; without it there is no idle timeout. */
  onIdleTimeout?: () => void;
  /** False when the quiet-presence rule says not to check in now. */
  takeQuietCheck: () => boolean;
  onDebugError: (error: unknown, message: string) => void;
}

export interface IdleTimeoutController {
  /** The caller went quiet: start (or restart) the countdown. */
  start: () => void;
  /** Stop the countdown and any pending hang-up. */
  clear: () => void;
  /** The caller's voice activity started. */
  onSpeaking: () => void;
  /** A final transcript of the caller. */
  onTranscript: (text: string) => void;
  /** The call is over: nothing may fire after this. */
  stop: () => void;
}

export function createIdleTimeoutController(deps: IdleTimeoutDeps): IdleTimeoutController {
  const { sessionId, onIdleTimeout, takeQuietCheck, onDebugError } = deps;
  let warningTimer: ReturnType<typeof setTimeout> | null = null;
  let goodbyeTimer: ReturnType<typeof setTimeout> | null = null;
  let hangUpTimer: ReturnType<typeof setTimeout> | null = null;
  let disconnecting = false;
  let waitingForWords = false;
  let finalGoodbye = false;
  let unansweredGoodbyes = 0;
  let goodbyeText = '';
  let ended = false;
  let wordsCountFrom = 0; // words before this are part of the last goodbye's window

  const hangUp = () => {
    hangUpTimer = null;
    if (!disconnecting || ended) return;
    onIdleTimeout?.();
  };

  const hangUpAfter = (ms: number) => {
    if (hangUpTimer) clearTimeout(hangUpTimer);
    hangUpTimer = setTimeout(hangUp, ms);
  };

  const sayGoodbye = () => {
    if (disconnecting) return;
    disconnecting = true;
    finalGoodbye = unansweredGoodbyes >= IDLE_TIMEOUT.MAX_IDLE_GOODBYES - 1;
    unansweredGoodbyes += 1;
    goodbyeText = IDLE_GOODBYE_CUE.fallback;
    diag.state('⏰ Idle timeout triggered - disconnecting', {
      threshold: IDLE_TIMEOUT.DISCONNECT_THRESHOLD_SECONDS,
      finalGoodbye,
    });
    try {
      cueSay(sessionId, IDLE_GOODBYE_CUE, {
        allowInterruptions: false,
        onText: (text) => {
          goodbyeText = text;
        },
      });
      hangUpAfter(IDLE_TIMEOUT.DISCONNECT_DELAY_MS); // time for the line to finish
    } catch (e) {
      onDebugError(e, 'Failed to say idle goodbye');
      hangUp(); // still end the call
    }
  };

  const clear = () => {
    if (warningTimer) clearTimeout(warningTimer);
    if (goodbyeTimer) clearTimeout(goodbyeTimer);
    if (hangUpTimer) clearTimeout(hangUpTimer);
    warningTimer = null;
    goodbyeTimer = null;
    hangUpTimer = null;
    disconnecting = false;
    waitingForWords = false;
    finalGoodbye = false;
  };

  const start = () => {
    if (!onIdleTimeout || disconnecting || ended) return;
    if (warningTimer) clearTimeout(warningTimer);
    if (goodbyeTimer) clearTimeout(goodbyeTimer);

    warningTimer = setTimeout(() => {
      if (disconnecting || !takeQuietCheck()) return;
      diag.state('⏰ Idle warning triggered', {
        threshold: IDLE_TIMEOUT.WARNING_THRESHOLD_SECONDS,
      });
      try {
        cueSay(sessionId, IDLE_CHECKIN_CUE, { allowInterruptions: true });
      } catch (e) {
        onDebugError(e, 'Failed to say idle warning');
      }
    }, IDLE_TIMEOUT.WARNING_THRESHOLD_SECONDS * 1000);

    goodbyeTimer = setTimeout(sayGoodbye, IDLE_TIMEOUT.DISCONNECT_THRESHOLD_SECONDS * 1000);
  };

  const onSpeaking = () => {
    if (!disconnecting) {
      clear(); // the caller is active
      return;
    }
    if (finalGoodbye || waitingForWords) return;
    waitingForWords = true; // the caller, or the goodbye heard back: wait for words
    hangUpAfter(IDLE_TIMEOUT.ECHO_CONFIRM_MS);
  };

  const onTranscript = (text: string) => {
    const ws = words(text);
    if (ws.length === 0) return;
    if (!disconnecting) {
      // Words outside a goodbye's window are the caller's own; they reset the count
      if (Date.now() >= wordsCountFrom) unansweredGoodbyes = 0;
      return;
    }
    // The words that stop a goodbye don't reset the count: if they were a garbled
    // echo (maybe in several pieces), the goodbyes still run out.
    if (finalGoodbye || looksLikeEcho(ws, goodbyeText)) return;
    clear();
    wordsCountFrom = Date.now() + IDLE_TIMEOUT.ECHO_CONFIRM_MS;
  };

  const stop = () => {
    ended = true;
    clear();
  };

  return { start, clear, onSpeaking, onTranscript, stop };
}
