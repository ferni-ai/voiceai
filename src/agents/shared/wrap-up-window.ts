/**
 * The window between telling the app a call is over (`conversation_end`) and
 * closing its room (call-wrap-up.ts). The call must never end on crisis risk,
 * and a caller who keeps talking hasn't left, so inside this window:
 * - crisis risk noted on this call (crisis-call-risk.ts) reopens it;
 * - a final caller line that is a clean sign-off (callerSignsOff: EVERY
 *   clause a goodbye or "thanks", "you too", "love you", no risk in it) leaves
 *   the call ending. A line with risk beyond its goodbye (farewell-risk.ts:
 *   "I won't be here tomorrow. Bye.", "tell my mom I love her. bye") is recorded
 *   as confirmed crisis risk (crisis-memory-hold.ts) and reopens it as a crisis
 *   hold, so no later goodbye ends it. A goodbye that says more ("thanks so much,
 *   that helped. bye", "talk soon. never") waits for the turn's
 *   crisis read: it ends on a clean read, reopens on risk, and stays open when
 *   no read settles (#2523). Any other line reopens it (the caller carried on);
 * - interim transcripts HOLD the app's hang-up (`conversation_hold`,
 *   `caller_speaking`), looked at no more than every HOLD_RESEND_MS; a look
 *   that reads a sign-off sends nothing. A hold never reopens the call;
 * - after a sign-off, the turn's crisis read starting holds the app too
 *   (`checking`), and the room is not closed until it settles (readPending).
 * Voice activity does none of this (caller-activity.ts).
 *
 * It reopens at most once. Once the room's teardown has begun, or the caller
 * has left, nothing reopens: crisis risk noted then is logged CRISIS_AFTER_END
 * at error level, for AFTER_END_WATCH_MS, so a person sees it.
 *
 * @module agents/shared/wrap-up-window
 */
import {
  crisisTurnOf,
  noteCrisisRisk,
  onCrisisRiskNoted,
} from '../../services/safety/crisis-call-risk.js';
import { markCrisisConfirmed } from '../../utils/crisis-memory-hold.js';
import { createLogger } from '../../utils/safe-logger.js';
import { callerSignsOff, containsLine } from './call-farewell.js';
import { awaitTurnReads, type CallerWatch } from './caller-activity.js';
import { farewellRisk, hasGoodbyeClause } from './farewell-risk.js';

const log = createLogger({ module: 'wrap-up-window' });

export type ContinueReason = 'crisis_hold' | 'caller_spoke';
export type HoldReason = 'caller_speaking' | 'checking';

/** Interim transcripts are looked at for a hold no more than once per this. */
export const HOLD_RESEND_MS = 500;
/** While a goodbye that said more waits on its crisis read, the app is held this often. */
export const CHECK_STEP_MS = 1_000;
/** How long after the end crisis risk is still logged CRISIS_AFTER_END. */
export const AFTER_END_WATCH_MS = 30_000;

export interface WrapUpWindow {
  /** The call carried on: nothing may close it now. */
  readonly continued: boolean;
  /** A sign-off was heard and its crisis read hasn't settled (bounded). */
  readPending: () => boolean;
  /** Reopen the call, once, unless teardown has begun or the caller has left. */
  reopen: (reason: ContinueReason) => void;
  /** The room is being closed (or the caller left): stop listening; log late crisis risk. */
  tearDown: () => void;
}

/**
 * A farewell with risk (farewell-risk.ts): confirmed first, as a pattern match is
 * (notePatternRisk), so post-call memory stays held (crisis-memory-hold.ts), then noted on the
 * call, which reopens it as a crisis hold (onCrisisRiskNoted).
 */
function noteFarewellRisk(sessionId: string, text: string): void {
  markCrisisConfirmed(sessionId);
  noteCrisisRisk(sessionId, Date.now(), crisisTurnOf(text));
}

export function openWrapUpWindow(opts: {
  sessionId: string;
  /**
   * `lines`: the caller's STT finals whose turns' conversation items haven't
   * arrived. Those items still follow, and are never a fresh goodbye.
   */
  onContinue: (reason: ContinueReason, lines: string[]) => void;
  /** Hold the app's hang-up (only an app call has one). */
  onHold?: (reason: HoldReason) => void;
  caller?: CallerWatch;
  /** Anyone besides Ferni still in the room. */
  callerInRoom: () => boolean;
  setTimer: (fn: () => void, ms: number) => unknown;
  now?: () => number;
}): WrapUpWindow {
  const { sessionId } = opts;
  const now = opts.now ?? Date.now;
  const stops: Array<() => void> = [];
  let continued = false;
  let tornDown = false;
  let lastLook = -Infinity;
  /** STT finals whose turns' conversation items haven't arrived (an item contains its finals). */
  let awaitingItems: string[] = [];
  const stop = (): void => stops.splice(0).forEach((fn) => fn());
  const afterEnd = (): void =>
    log.error({ sessionId }, 'CRISIS_AFTER_END crisis risk noted after the call ended');
  const ended = (): boolean => tornDown || !opts.callerInRoom();
  const hold = (reason: HoldReason): void => {
    if (opts.onHold && !ended()) opts.onHold(reason);
  };

  const reads = awaitTurnReads({
    sessionId,
    caller: opts.caller,
    setTimer: opts.setTimer,
    onReadStart: () => hold('checking'),
  });
  stops.push(reads.stop);

  const win: WrapUpWindow = {
    get continued() {
      return continued;
    },
    readPending: reads.pending,
    reopen: (reason) => {
      if (continued || ended()) {
        if (!continued && reason === 'crisis_hold') afterEnd();
        return;
      }
      continued = true;
      stop();
      opts.onContinue(reason, awaitingItems);
    },
    tearDown: () => {
      if (tornDown || continued) return;
      tornDown = true;
      stop();
      const late = onCrisisRiskNoted((id) => {
        if (id === sessionId) afterEnd();
      });
      opts.setTimer(late, AFTER_END_WATCH_MS);
    },
  };

  /**
   * Rule 1 (#2523): hold the app and the room until the turn's crisis read. It
   * ends normally on a clean read; risk the read finds reopens the call (the
   * listener below); a read that never settles keeps it open. Nothing is
   * recorded from the words alone.
   */
  const awaitRead = (): void => {
    const step = (): void => {
      if (continued || ended()) return;
      const outcome = reads.outcome();
      if (outcome === 'settled') return; // a clean read: the goodbye stands
      if (outcome !== 'waiting') return win.reopen('caller_spoke'); // fails closed: no clean read
      hold('checking');
      opts.setTimer(step, CHECK_STEP_MS);
    };
    step();
  };

  stops.push(
    onCrisisRiskNoted((id) => {
      if (id === sessionId) win.reopen('crisis_hold');
    })
  );
  if (opts.caller) {
    stops.push(
      opts.caller.onWords(({ text, final, item }) => {
        if (final) {
          awaitingItems = item
            ? awaitingItems.filter((line) => !containsLine(text, line))
            : [...awaitingItems, text];
          if (callerSignsOff(text)) return; // the turn's read still holds the end (reads)
          if (!farewellRisk(text)) {
            // A goodbye that said more ("thanks so much, that helped. bye") is no clean
            // sign-off: the turn's read decides. Anything else: the caller carried on.
            return hasGoodbyeClause(text) ? awaitRead() : win.reopen('caller_spoke');
          }
          // Record it, so no later goodbye can end this call (crisisRiskThisCall, for its TTL);
          // noting it reopens the call as a crisis hold (the listener above)
          noteFarewellRisk(sessionId, text);
          return win.reopen('crisis_hold');
        }
        if (now() - lastLook < HOLD_RESEND_MS) return;
        lastLook = now();
        if (!callerSignsOff(text)) hold('caller_speaking');
      })
    );
  }
  return win;
}
