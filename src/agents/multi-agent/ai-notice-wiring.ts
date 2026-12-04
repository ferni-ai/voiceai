/**
 * The AI notice's 3-hour repeat (AI_NOTICE_SPOKEN, shared/ai-notice.ts), installed on each
 * persona's AgentSession with the turn observers (turn-observers.ts installDirectorNotes).
 *
 * At a turn boundary only: once one of the persona's replies has finished playing and a short
 * beat has passed with the persona still listening. Never while the caller is mid-utterance,
 * never mid-sentence, never on a closing call, and never on a crisis turn: a crisis decision on
 * this turn (crisis-gate-signal.ts) or a crisis read still pending defers it to the next normal
 * turn. Spoken in this persona's voice, interruptible; a notice the caller talks over is not
 * counted and is said again at the next boundary.
 *
 * Risk on the call (crisis-call-risk.ts crisisRiskThisCall), not just on this turn: the due notice
 * waits, but never more than RISK_DEFER_CAP_MS past its due time, so it cannot vanish for the
 * rest of a long call. Past that it is said at the next boundary the gate passed, once the last
 * CALM_TURNS caller turns had no crisis read (a gate decision or a risk noted on the call). The
 * 30 minutes is a placeholder for counsel: the crisis protocol against the 3-hour rule.
 *
 * A crisis read on this call while the notice is playing (a gate decision, or risk noted) stops it
 * mid-play: the crisis turn goes first, and the cut notice is not counted, so it waits out the
 * risk like any due notice. A classifier read still in flight on the call holds a due notice at
 * any time, past the cap too, until it settles.
 *
 * @module agents/multi-agent/ai-notice-wiring
 */

import { voice } from '@livekit/agents';
import {
  crisisReadInFlight,
  crisisRiskThisCall,
  onCrisisRiskNoted,
} from '../../services/safety/index.js';
import { errorFields } from '../../utils/error-class.js';
import { createLogger } from '../../utils/safe-logger.js';
import { CRISIS_GATE_SIGNAL, crisisVerdictPending } from '../safety/crisis-gate-signal.js';
import {
  aiNoticeEnabled,
  repeatDue,
  repeatSpeaking,
  type NoticeDeps,
} from '../shared/ai-notice.js';
import { watchCaller } from '../shared/caller-activity.js';
import { farewellSaid } from '../shared/call-farewell.js';
import { isSessionClosing } from '../shared/session-closing-tracker.js';

const log = createLogger({ module: 'ai-notice-wiring' });

/** The pause after a reply before the notice, so a caller about to answer goes first. */
export const NOTICE_BEAT_MS = 800;
/** With crisis risk on the call, how long past due the notice may wait (placeholder for counsel). */
const RISK_DEFER_CAP_MS = 30 * 60 * 1000;
/** Past that cap, how many caller turns in a row must have had no crisis read. */
const CALM_TURNS = 3;

const EV = voice.AgentSessionEventTypes;

interface SpeechHandleLike {
  interrupted: boolean;
  waitForPlayout: () => Promise<void>;
  interrupt: (force?: boolean) => unknown;
}

export interface NoticeSession {
  on: (event: string, fn: (ev: never) => void) => unknown;
  off: (event: string, fn: (ev: never) => void) => unknown;
  say: (text: string, options?: { allowInterruptions?: boolean }) => SpeechHandleLike;
}

export interface WiringDeps extends NoticeDeps {
  setTimer?: (fn: () => void, ms: number) => unknown;
}

/** Watch one persona session for a turn boundary where a due repeat may be said. */
export function installAiNotice(
  input: { session: object; sessionId: string; cleanupFunctions: Array<() => void> },
  deps: WiringDeps = {}
): void {
  if (!aiNoticeEnabled(deps.env)) return;
  const { sessionId, cleanupFunctions } = input;
  const session = input.session as NoticeSession;
  const now = deps.now ?? Date.now;
  const setTimer = deps.setTimer ?? setTimeout;
  const caller = watchCaller(session);
  let state = 'initializing';
  let spoke = false;
  /** When the last reply finished: a crisis signal after it belongs to the turn now ending. */
  let turnStartedAt = 0;
  /** The last crisis read on this call: a gate decision, or risk noted (a classifier's included). */
  let crisisAt = -1;
  /** When each of the last CALM_TURNS turns started, oldest first. */
  const turnStarts: number[] = [];
  /** The notice now playing, if one is: a crisis read on the call stops it. */
  let playing: SpeechHandleLike | null = null;

  const crisisTurn = (since: number): boolean =>
    crisisAt >= since || crisisVerdictPending(session) !== null;
  const calm = (): boolean => turnStarts.length === CALM_TURNS && crisisAt < (turnStarts[0] ?? 0);
  /** Why risk on the call still holds a due notice, or null once it may be said. */
  const riskHold = (): string | null => {
    const at = now();
    if (!crisisRiskThisCall(sessionId, undefined, at)) return null;
    // Due RISK_DEFER_CAP_MS ago already? The same rule as repeatDue, read at that earlier moment.
    const pastCap = repeatDue(sessionId, { ...deps, now: () => at - RISK_DEFER_CAP_MS }) !== null;
    if (!pastCap) return 'crisis risk on the call';
    return calm() ? null : `crisis risk on the call, under ${CALM_TURNS} calm turns`;
  };
  const quiet = (): boolean =>
    state === 'listening' &&
    !caller.busy() &&
    !isSessionClosing(sessionId) &&
    !farewellSaid(sessionId);

  const sayIfDue = (since: number): void => {
    const text = repeatDue(sessionId, deps);
    if (!text || !quiet()) return;
    if (crisisTurn(since)) return log.info({ sessionId }, 'AI notice due, deferred: crisis turn');
    if (crisisReadInFlight(sessionId)) {
      return log.info({ sessionId }, 'AI notice due, deferred: a crisis read in flight');
    }
    const held = riskHold();
    if (held) return log.info({ sessionId }, `AI notice due, deferred: ${held}`);
    repeatSpeaking(sessionId, true);
    let handle: SpeechHandleLike;
    try {
      handle = session.say(text, { allowInterruptions: true });
    } catch (error) {
      repeatSpeaking(sessionId, false);
      return log.warn({ sessionId, ...errorFields(error) }, 'AI notice not spoken');
    }
    playing = handle;
    const ended = (): void => {
      if (playing === handle) playing = null;
    };
    handle.waitForPlayout().then(
      () => {
        ended();
        repeatSpeaking(sessionId, false, !handle.interrupted, deps); // a cut notice is not counted
      },
      (error: unknown) => {
        ended();
        repeatSpeaking(sessionId, false);
        log.warn({ sessionId, ...errorFields(error) }, 'AI notice playout failed');
      }
    );
  };

  const onState = (ev: { newState?: string }): void => {
    state = ev.newState ?? state;
    if (state === 'speaking') spoke = true;
    if (state !== 'listening' || !spoke) return;
    spoke = false;
    const since = turnStartedAt;
    turnStartedAt = now();
    turnStarts.push(since);
    if (turnStarts.length > CALM_TURNS) turnStarts.shift();
    if (repeatDue(sessionId, deps)) setTimer(() => sayIfDue(since), NOTICE_BEAT_MS);
  };
  const onCrisis = (): void => {
    crisisAt = now();
    const cut = playing;
    if (!cut) return;
    playing = null;
    try {
      cut.interrupt(true);
      log.info({ sessionId }, 'AI notice stopped mid-play: crisis read on the call');
    } catch (error) {
      log.warn({ sessionId, ...errorFields(error) }, 'AI notice not stopped');
    }
  };
  const stopRisk = onCrisisRiskNoted((id) => {
    if (id === sessionId) onCrisis();
  });
  session.on(EV.AgentStateChanged, onState);
  session.on(CRISIS_GATE_SIGNAL, onCrisis);
  cleanupFunctions.push(() => {
    session.off(EV.AgentStateChanged, onState);
    session.off(CRISIS_GATE_SIGNAL, onCrisis);
    stopRisk();
    caller.stop();
  });
}
