/**
 * BARGE_IN_SOFT_PAUSE=on (off by default): when the caller has talked over
 * Ferni for SUSTAINED_SPEECH_MS, pause his audio instead of cutting the reply,
 * then wait for proof (barge-in-fastpath.ts runs the decision).
 *
 * Prod iPhone calls, 2026-10-21: the sustained-speech fast path fired 6 times
 * on iOS and never on web or phone. Each time no transcript words had arrived,
 * and LiveKit's barge-in model judged 4 of the 6 not an interruption. A
 * speakerphone hearing Ferni or the room keeps the voice detector "speaking",
 * and the hard interrupt ended his reply mid-sentence for good. Waiting for
 * words instead is too slow (Ink-2's first word comes about 1.6 s in), so the
 * fast path stops Ferni's audio at once and then decides:
 * - a real word that is neither a backchannel nor Ferni's own echo, or the
 *   barge-in model's isInterruption, cuts the reply as before;
 * - nothing within BARGE_IN_SOFT_PAUSE_CONFIRM_MS (1200 ms) resumes the
 *   reply where it paused. A short "hold on" can end before Ink-2 sends its
 *   words, so once the caller goes quiet the pause waits a further
 *   BARGE_IN_SOFT_PAUSE_STT_GRACE_MS (700 ms) for them: it resumes at the later
 *   of the window's end and that grace's end, never past window + grace.
 *   For POST_RESUME_BACKSTOP_MS after a resume, two real words cut the reply.
 *
 * The pause is the one LiveKit uses for its own false interruptions: the
 * session's audio output pause()/resume(). The room output clears its queued
 * audio on pause (room_io/_output.js), so the resume buffer (resume-buffer.ts)
 * sits in front of it and replays what was cleared: the caller hears no gap.
 * LiveKit's agent state stays 'speaking' through it, so the pause marks the
 * reply held (shared/playout-hold.ts) for whatever counts playout (#2545).
 *
 * @module agents/multi-agent/barge-in-soft-pause
 */
import { voice } from '@livekit/agents';
import { flagOn } from '../../config/env-flag.js';
import { errorFields } from '../../utils/error-class.js';
import { getLogger } from '../../utils/safe-logger.js';
import { setPlayoutHeld } from '../shared/playout-hold.js';
import { noteBargeIn } from '../shared/turn-receipt-session.js';
import { holdBypassedFor } from './crisis-hold-bypass.js';
import { drainOutputQueueBeforeClear } from './duplex-fast-yield.js';
import { speechPausedForCaller } from './interruption-config.js';
import type { LiveCallBehaviorsInput } from './live-call-behaviors.js';
import { ensureResumeBuffer, findResumeBuffer } from './resume-buffer.js';

const log = getLogger();

/** How long a soft pause waits for proof before Ferni goes on. */
export const SOFT_PAUSE_CONFIRM_MS = 1200;
/** After the caller goes quiet, how long a soft pause waits for words still in STT. */
export const SOFT_PAUSE_STT_GRACE_MS = 700;

export interface SoftPause {
  /** Pause Ferni's audio; false when the output can't pause (then the fast path interrupts). */
  pause: () => boolean;
  /** Play on from where the pause stopped. */
  resume: () => void;
  /** Drop a cut reply's held audio, so the cut ends at once (set only when cutDropsHeld). */
  dropCut?: () => void;
  confirmMs: number;
  graceMs: number;
  /** SOFT_PAUSE_ONE_OUTCOME=on: a pause decided 'interrupted' clears its watchdog (#3857). */
  oneOutcome?: boolean;
  /** One line per decision: BARGE_IN_SOFT_PAUSE {outcome, why, pausedMs}. */
  log?: (fields: Record<string, unknown>) => void;
}

type Env = Record<string, string | undefined>;

export function softPauseConfirmMs(env: Env = process.env): number {
  const ms = Number(env.BARGE_IN_SOFT_PAUSE_CONFIRM_MS);
  return Number.isInteger(ms) && ms >= 200 && ms <= 5000 ? ms : SOFT_PAUSE_CONFIRM_MS;
}

export function softPauseGraceMs(env: Env = process.env): number {
  const ms = Number(env.BARGE_IN_SOFT_PAUSE_STT_GRACE_MS);
  return Number.isInteger(ms) && ms >= 200 && ms <= 2000 ? ms : SOFT_PAUSE_STT_GRACE_MS;
}

/** The soft pause when BARGE_IN_SOFT_PAUSE=on, else undefined (the fast path interrupts). */
export function softPauseFromEnv(
  env: Env,
  io: Omit<SoftPause, 'confirmMs' | 'graceMs' | 'oneOutcome'>
): SoftPause | undefined {
  if (env.BARGE_IN_SOFT_PAUSE !== 'on') return undefined;
  const oneOutcome = flagOn('SOFT_PAUSE_ONE_OUTCOME', env);
  return {
    ...io,
    confirmMs: softPauseConfirmMs(env),
    graceMs: softPauseGraceMs(env),
    oneOutcome,
    dropCut: cutDropsHeld(env, oneOutcome, io.log) ? io.dropCut : undefined,
  };
}

/** Env objects already told that SOFT_PAUSE_CUT_DROPS_HELD was refused (once per process in prod). */
const refusedCutDrop = new WeakSet<Env>();

/**
 * SOFT_PAUSE_CUT_DROPS_HELD counts only with SOFT_PAUSE_ONE_OUTCOME on: without it the cut
 * reply's watchdog still runs after the drop (#3857), so the pair goes on together or not at all.
 */
function cutDropsHeld(env: Env, oneOutcome: boolean, log: SoftPause['log']): boolean {
  if (!flagOn('SOFT_PAUSE_CUT_DROPS_HELD', env)) return false;
  if (oneOutcome) return true;
  if (!refusedCutDrop.has(env)) {
    refusedCutDrop.add(env);
    log?.({ event: 'cut-drop-refused', reason: 'one-outcome-off' });
  }
  return false;
}

type Handler = (...args: unknown[]) => void;

/**
 * LiveKit's current reply can be cut. A reply said with allowInterruptions:
 * false (greetings, handoff hellos and goodbyes) can't: session.interrupt()
 * throws, so a soft pause on it would never end. Unknown counts as no.
 */
export function currentReplyInterruptible(session: unknown): boolean {
  const speech = (
    session as {
      _activity?: { currentSpeech?: { allowInterruptions?: boolean; interrupted?: boolean } };
    }
  )?._activity?.currentSpeech;
  return speech?.allowInterruptions === true && speech.interrupted !== true;
}

/**
 * Interrupt the active reply and drain its hardware audio queue only after
 * `session.interrupt()` succeeds on an interruptible reply. Draining before
 * `session.interrupt()` pauses/drops `ResumeBufferOutput` on non-interruptible
 * greetings when speakerphone echo triggers the sustained-speech fast path,
 * causing `session.interrupt()` to throw and deadlocking the greeting forever.
 */
export function interruptFastPathReply(
  session: LiveCallBehaviorsInput['session'],
  sessionId: string,
  env: Env = process.env
): boolean {
  const canDrain = currentReplyInterruptible(session);
  try {
    session.interrupt();
  } catch (error) {
    log.warn({ sessionId, ...errorFields(error) }, 'barge-in fast path: interrupt failed');
    return false;
  }
  noteBargeIn(session, 'fastpath');
  if (canDrain) drainOutputQueueBeforeClear(session.output?.audio, env, true);
  return true;
}

/**
 * The soft pause for a live call, on its session's audio output, or undefined
 * with the flag off. Keeps a resume buffer in front of the room output (as
 * NEVER_SILENT=on does; the room sets its output after this runs).
 */
export function liveCallSoftPause(
  input: LiveCallBehaviorsInput,
  env: Env = process.env
): SoftPause | undefined {
  const { session, sessionId, sessionEventHandlers } = input;
  const output = session as unknown as { output: { audio: voice.AudioOutput | null } };
  const soft = softPauseFromEnv(env, {
    pause: () => {
      const audio = output.output.audio;
      if (!audio?.canPause || !currentReplyInterruptible(session)) return false;
      const resumeBuffer = findResumeBuffer(audio);
      if (resumeBuffer)
        resumeBuffer.pauseNow(); // sustained speech: never held
      else audio.pause();
      setPlayoutHeld(session, true);
      return true;
    },
    resume: () => {
      // Released either way: if LiveKit took the pause over, its agent state now says so.
      setPlayoutHeld(session, false);
      // LiveKit paused this reply itself in the meantime: its resume or cut owns it.
      if (speechPausedForCaller(session)) return;
      output.output.audio?.resume();
    },
    dropCut: () => {
      findResumeBuffer(output.output.audio)?.dropCutReply();
    },
    log: (fields) => log.info({ sessionId, ...fields }, 'BARGE_IN_SOFT_PAUSE'),
  });
  if (!soft) return undefined;
  const events = input.sessionWithEvents as { on: (event: string, handler: Handler) => void };
  const wrap = () =>
    ensureResumeBuffer(
      output,
      (fields) => log.info({ sessionId, ...fields }, 'REPLY_RESUME'),
      env,
      holdBypassedFor(sessionId)
    );
  // A session with no audio output can't pause: the fast path interrupts, as with the flag off.
  if (!wrap()) {
    soft.log?.({ event: 'no-output' });
    return undefined;
  }
  for (const event of ['speech_created', 'agent_state_changed', 'user_state_changed']) {
    events.on(event, wrap);
    sessionEventHandlers.push({ event, handler: wrap });
  }
  return soft;
}

/** Send the barge-in model's verdicts (BARGE_IN_DECISION) to a soft pause. */
export function onBargeInVerdict(
  input: LiveCallBehaviorsInput,
  handler: (ev: unknown) => void
): void {
  const events = input.sessionWithEvents as { on: (event: string, handler: Handler) => void };
  const event = voice.AgentSessionEventTypes.OverlappingSpeech;
  events.on(event, handler as Handler);
  input.sessionEventHandlers.push({ event, handler: handler as Handler });
}

/**
 * BARGE_IN_PAUSE_HOLD: a verdict that the overlap is a backchannel (isInterruption false) ends the
 * held pause for good, so the reply plays straight on with no pause and no replay.
 */
export function cancelHoldOnBackchannel(input: LiveCallBehaviorsInput): void {
  if (!flagOn('BARGE_IN_PAUSE_HOLD')) return;
  const { session } = input;
  onBargeInVerdict(input, (ev) => {
    if ((ev as { isInterruption?: boolean })?.isInterruption !== false) return;
    findResumeBuffer(session.output.audio)?.cancelHold();
  });
}
