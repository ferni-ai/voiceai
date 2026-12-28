/**
 * A small sound when a reply is slow to start: "Mm." / "Hmm." at the turn.
 *
 * Gaps between turns are typically ~200 ms (Levinson & Torreira 2015), often
 * opened with a reaction or filler while the content is still being planned;
 * gaps past ~700 ms are heard as reluctance (Kendrick & Torreira 2015). Our
 * first words take 2-4 s (STT
 * end of turn + LLM + TTS, measured 2026-09-28), so after a short wait we play
 * a cached reaction clip, and the reply follows it. It is kept rare (every
 * other turn at most, half the time) because the same sound on every turn is
 * a tic, the thing the opener gate removes from the text.
 *
 * Off by default (TURN_OPENING_SOUND=on enables it). On a dev call
 * (2026-10-04) every "Mm" was followed by the reply 20-250 ms later, so the
 * clip landed on the start of Ferni's own sentence, which usually opens with
 * an acknowledgement anyway ("Mm. Good to hear."). Fillers only help when the
 * wait is long (around 4 s, arXiv 2507.22352); replies now start in about 1 s.
 *
 * TURN_OPENING_SOUND=early is the latency mode. Of a ~1.4 s reply gap (dev +
 * prod, 2026-10-10, n=1,100 turns) ~0.45 s is ink deciding the turn is over
 * and ~0.9 s runs from that commit to the reply's first audio, mostly the
 * model's first words. In early mode the clip plays TURN_OPENING_EARLY_MS
 * (120) after the commit, only while no reply words have reached TTS (so the
 * reply is still >= ~0.4 s away), chosen from the caller's words, never the
 * same clip twice running and never on two turns in a row. The reply's first
 * audio waits for the clip to end (no overlap) and its own stock opener is
 * trimmed (turnOpenedSince, opener-gate.ts): "Mm." then "That's a lot.", not
 * "Mm." then "Mm, that's a lot."
 *
 * @module agents/integrations/turn-opening-sound
 */

import { flagOn } from '../../config/env-flag.js';
import { createLogger, replyForLog } from '../../utils/safe-logger.js';
import {
  CRISIS_GATE_SIGNAL,
  crisisDecidedOn,
  crisisVerdictPending,
} from '../safety/crisis-gate-signal.js';
import {
  noteOpeningSound,
  slowSoundBlocksEarly,
  slowSoundOpenedReply,
} from './opening-sound-ledger.js';
import { callIsGrave, sessionIsGrave } from './presence-heavy.js';

const log = createLogger({ module: 'TurnOpeningSound' });

export const TURN_OPENING = {
  /** Play only if the agent is still silent this long after the turn ends. */
  waitMs: 650,
  probability: 0.5,
  /** No opening sound right after a backchannel: "mm ... mm". */
  afterBackchannelMs: 2500,
} as const;

/** Whether to attach the opening sound at all (opt-in, see module doc). */
export function turnOpeningSoundEnabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  return env.TURN_OPENING_SOUND === 'on' || env.TURN_OPENING_SOUND === 'early';
}

/** Early (latency) mode's wait after the commit, or null when the mode is not early. */
export function earlyOpeningWaitMs(
  env: Record<string, string | undefined> = process.env
): number | null {
  if (env.TURN_OPENING_SOUND !== 'early') return null;
  const fallback = flagOn('PREEMPTIVE_SUBSECOND_BRIDGE', env) ? 60 : 120;
  const ms = Number(env.TURN_OPENING_EARLY_MS ?? String(fallback));
  return Number.isFinite(ms) && ms >= 0 ? ms : fallback;
}

/**
 * Delay-aware fallback wait on consecutive turns under `PREEMPTIVE_SUBSECOND_BRIDGE=on`.
 * Instead of unconditionally skipping every other turn (leaving alternating slow turns at
 * 1.1-1.4 s), wait 260 ms after commit and only play a non-repeating clip if reply text and
 * audio still have not arrived. Fast replies (<260 ms) stay completely clean.
 */
export function earlyConsecutiveSlowWaitMs(
  env: Record<string, string | undefined> = process.env
): number | undefined {
  if (env.TURN_OPENING_SOUND !== 'early' || !flagOn('PREEMPTIVE_SUBSECOND_BRIDGE', env)) {
    return undefined;
  }
  return 260;
}

const LAUGH = /\b(?:ha(?:ha)+|hah|lol|lmao)\b|\[laugh/i;
const GRIEF = /\b(?:died|passed away|funeral|cancer|diagnos\w*|miscarriage|hospice)\b/i;
const GOOD =
  /\b(?:got the job|got engaged|engaged|promoted|promotion|pregnant|we won|i won|great news|guess what|so excited)\b/i;
const HARD =
  /\b(?:stress\w*|exhaust\w*|tired|rough|awful|terrible|overwhelm\w*|fired|laid off|broke up|divorce|sick|hurt|anxious|worried|scared|lonely|sad|long day)\b/i;

/**
 * Early mode's clip for these words, or null: none for a laugh (a laugh-along
 * answers that), a short turn ("okay", "how are you?") or a repeat of the last
 * clip. On a grave moment (`heavy`, callIsGrave in presence-heavy.ts) only "Mm".
 * `moment`: a win or a story turning, so one of these takes instead.
 * Clips are the persona's cached backchannels (conversational-audio-cache.ts).
 */
export function earlyOpeningClip(
  transcript: string,
  lastClip: string | null,
  heavy = false,
  moment: readonly string[] = []
): string | null {
  const take = momentClip(transcript, lastClip, heavy, moment);
  return take === undefined ? plainOpeningClip(transcript, lastClip, heavy) : take;
}

/**
 * A win or a story turning (moment-sounds.ts): "Ayyy!" / "Ooooh." in place of the plain
 * clip, or undefined for the plain clip (no takes, a short turn, a laugh, grief, hard news).
 */
function momentClip(
  transcript: string,
  lastClip: string | null,
  heavy: boolean,
  moment: readonly string[]
): string | null | undefined {
  const plain = moment.length === 0 || heavy || GRIEF.test(transcript) || HARD.test(transcript);
  const words = transcript.trim().split(/\s+/).filter(Boolean);
  if (plain || words.length < 3 || LAUGH.test(transcript)) return undefined;
  return moment.find((clip) => clip !== lastClip) ?? null;
}

function plainOpeningClip(
  transcript: string,
  lastClip: string | null,
  heavy: boolean
): string | null {
  const words = transcript.trim().split(/\s+/).filter(Boolean);
  if (words.length < 3 || LAUGH.test(transcript)) return null;
  const question = /\?\s*$/.test(transcript.trim());
  const options =
    heavy || GRIEF.test(transcript)
      ? ['Mm']
      : GOOD.test(transcript)
        ? ['Oh', 'Whoa']
        : HARD.test(transcript)
          ? ['Oof', 'Mm']
          : question
            ? words.length > 4
              ? ['Hmm', 'Mm']
              : []
            : ['Mm', 'Yeah'];
  return options.find((clip) => clip !== lastClip) ?? null;
}

/** When each session's current turn was opened by a clip (early mode). */
const openedAt = new WeakMap<object, number>();

/** A clip played after the request began, or a slow-turn sound opened this turn. */
export function replyOpenedBySound(session: object, askedAt: number): boolean {
  return slowSoundOpenedReply(session) || turnOpenedSince(session, askedAt);
}

/** Whether a turn-opening clip played for this session at or after `since`. */
export function turnOpenedSince(session: object, since: number): boolean {
  return (openedAt.get(session) ?? -1) >= since;
}

/** What early mode needs besides the clips. */
export interface EarlyOpening {
  waitMs: number;
  /** Whether the reply's words reached TTS at or after this time. */
  replyTextSince: (since: number) => boolean;
  /** The clip's length in ms (0 when unknown). */
  clipMs: (text: string) => number;
  /** Hold the reply's first audio this long. */
  holdReply: (ms: number) => void;
  /**
   * The pause hold has this turn's reply waiting (pauseHoldHolding, pause-hold.ts). The clip is
   * then skipped: played 120 ms after a hesitant commit, it lands in the pause the hold waits
   * out, and the reply comes up to ~2.5 s later, so the "Mm" reads as a cut-in, then dead air.
   */
  replyHeld?: () => boolean;
  /**
   * Optional delay-aware wait (ms) for a turn right after an opened turn: instead of skipping
   * unconditionally, wait this long and play a non-repeating clip only if reply text and audio
   * still have not arrived (keeps fast consecutive turns clean and slow ones sub-700 ms).
   */
  consecutiveSlowWaitMs?: number;
  /** Logged with each early clip and skip, so a night's logs can join them to the hold's lines. */
  sessionId?: string;
  /** MOMENT_SOUNDS: the takes for these words, or none (moment-sounds.ts). */
  momentTakes?: (transcript: string) => readonly string[];
}

export interface TurnOpeningMoment {
  /** The user's final words for the turn. */
  transcript: string;
  /** Whether the previous turn got an opening sound. */
  playedLastTurn: boolean;
  sinceLastClipMs: number;
  /** Hard news lately or crisis risk (callIsGrave, presence-heavy.ts): "Mm" or nothing. */
  heavy?: boolean;
}

/** The clip text to play, or null. */
export function turnOpeningClip(
  m: TurnOpeningMoment,
  random: () => number = Math.random
): string | null {
  if (m.playedLastTurn) return null;
  if (m.sinceLastClipMs < TURN_OPENING.afterBackchannelMs) return null;
  if (random() >= TURN_OPENING.probability) return null;
  // Thinking about a question sounds like "hmm"; taking in news, "mm".
  const question = /\?\s*$/.test(m.transcript.trim());
  if (question && m.heavy) return null;
  return question ? 'Hmm' : 'Mm';
}

/** A clip older than this can no longer be cut (direct-clip-track.ts cancelIfFresh's window is 200 ms). */
const OPENER_CUT_MS = 250;

interface SessionEvents {
  on: (event: string, handler: (ev: unknown) => void) => unknown;
  off: (event: string, handler: (ev: unknown) => void) => unknown;
}

/**
 * Watch the session: when the agent starts thinking about a reply and is
 * still silent after TURN_OPENING.waitMs, play an opening clip. Returns a
 * detach function.
 */
export function attachTurnOpeningSound(
  session: SessionEvents,
  clips: {
    playClip: (text: string) => boolean;
    lastPlayedAt: () => number;
    /** play() to the wire for a clip (clip-player.ts); early mode holds the reply for it too. */
    wireDelayMs?: () => number;
    /** Cut a clip played moments ago (clip-player.ts cancelFresh); true if cut. */
    cancelFresh?: () => boolean;
  },
  lastUserTranscript: () => string,
  /** Whether reply audio was produced at or after this time (TTS first frame). */
  replyAudioSince: (since: number) => boolean = () => false,
  early?: EarlyOpening
): () => void {
  let timer: NodeJS.Timeout | null = null;
  let playedLastTurn = false;
  let lastClip: string | null = null;
  let lastThinkingTurn = -1;
  let userStartedAt = 0;
  let userSpeaking = false;
  let openerPlayedAt = 0;
  const cancel = (): void => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  // CRISIS_NO_OPENING_SOUND: no "Mm" while a crisis verdict is pending or the gate acted on this
  // call, as for the slow-turn sound and the tool hum (slow-turn-wiring.ts, tool-hum.ts).
  const crisisHolds = (): boolean =>
    flagOn('CRISIS_NO_OPENING_SOUND') &&
    (crisisDecidedOn(session) || crisisVerdictPending(session) !== null);
  // A verdict lands just after an opener started: cut it and let the reply go at once (a queued
  // opener never plays: crisisHolds, above, is checked when its wait ends and the gate has marked the call).
  const onCrisisDecision = (): void => {
    if (!flagOn('CRISIS_NO_OPENING_SOUND')) return;
    if (Date.now() - openerPlayedAt >= OPENER_CUT_MS || !clips.cancelFresh?.()) return;
    early?.holdReply(0);
    log.info({ sessionId: early?.sessionId }, 'TURN_OPENING_CUT_CRISIS');
  };
  // Hard news in this turn or the last few, or crisis risk on the call (presence-heavy.ts).
  const heavy = (): boolean =>
    sessionIsGrave(session) || callIsGrave(undefined, [lastUserTranscript()]);
  // MOMENT_SOUNDS: a cheer or lean-in in place of the plain clip, never on a grave turn.
  const openingFor = (said: string, grave: boolean): string | null =>
    earlyOpeningClip(said, lastClip, grave, grave ? [] : (early?.momentTakes?.(said) ?? []));
  // The agent goes "thinking" on ink's early end-of-turn, which is often only a
  // pause: if the caller carries on, the "Mm" would land on top of them.
  const onUserState = (ev: unknown): void => {
    userSpeaking = (ev as { newState?: string }).newState === 'speaking';
    if (!userSpeaking) return;
    userStartedAt = Date.now();
    cancel();
  };
  const playEarly = (thinkingAt: number, skipTurn: boolean, consecutiveFallback: boolean): void => {
    // Words already at TTS *after* commit mean audio in ~120 ms: a clip would only delay it.
    // Check from `thinkingAt` (not `userStartedAt`) so pre-commit speculative/preemptive tokens
    // that arrived while the caller was still speaking never suppress TURN_OPENING_EARLY.
    if (!early || (skipTurn && !consecutiveFallback) || early.replyTextSince(thinkingAt)) return;
    if (slowSoundBlocksEarly(session)) return; // one sound a turn (opening-sound-ledger.ts)
    // Not right after a backchannel either: "mm-hm ... Mm".
    if (Date.now() - clips.lastPlayedAt() < TURN_OPENING.afterBackchannelMs) return;
    if (early.replyHeld?.()) {
      log.info(
        { sessionId: early.sessionId, afterCommitMs: Date.now() - thinkingAt },
        'TURN_OPENING_SKIPPED_HOLD'
      );
      return;
    }
    const text = openingFor(lastUserTranscript(), heavy());
    playedLastTurn = text !== null && clips.playClip(text);
    if (!playedLastTurn || text === null) return;
    lastClip = text;
    openerPlayedAt = Date.now();
    openedAt.set(session, Date.now());
    noteOpeningSound(session, 'early');
    const clipMs = early.clipMs(text);
    // The clip is heard only once it reaches the wire: hold the reply until it
    // has finished there, not just until play() has fed it.
    const wireMs = clips.wireDelayMs?.() ?? 0;
    early.holdReply(clipMs + wireMs);
    log.info(
      {
        sessionId: early.sessionId,
        text: replyForLog(text),
        afterCommitMs: Date.now() - thinkingAt,
        clipMs,
        wireMs,
        ...(consecutiveFallback ? { consecutiveFallback: true } : {}),
      },
      'TURN_OPENING_EARLY'
    );
  };
  const onState = (ev: unknown): void => {
    cancel();
    if ((ev as { newState?: string }).newState !== 'thinking') return;
    const thinkingAt = Date.now();
    // Early mode opens a caller's turn once: never again after a tool call.
    if (early && userStartedAt === lastThinkingTurn) return;
    lastThinkingTurn = userStartedAt;
    // A turn after one with a clip normally skips; when consecutiveSlowWaitMs is set, wait
    // longer and only play a non-repeating clip if the reply is still genuinely slow.
    const skipTurn = early !== undefined && playedLastTurn;
    const consecutiveFallback =
      skipTurn &&
      typeof early?.consecutiveSlowWaitMs === 'number' &&
      Number.isFinite(early.consecutiveSlowWaitMs) &&
      early.consecutiveSlowWaitMs > 0;
    if (early) playedLastTurn = false;
    const waitMs = consecutiveFallback
      ? (early?.consecutiveSlowWaitMs ?? TURN_OPENING.waitMs)
      : (early?.waitMs ?? TURN_OPENING.waitMs);
    timer = setTimeout(() => {
      timer = null;
      if (userSpeaking) return;
      if (crisisHolds()) {
        log.info({ sessionId: early?.sessionId }, 'TURN_OPENING_SKIPPED_CRISIS');
        return;
      }
      // The reply's audio exists already; its playback is about to start.
      // In early mode, ignore pre-commit speculative frames produced before `thinkingAt`.
      if (replyAudioSince(early ? thinkingAt : userStartedAt)) return;
      if (early) {
        playEarly(thinkingAt, skipTurn, consecutiveFallback);
        return;
      }
      const text = turnOpeningClip({
        transcript: lastUserTranscript(),
        playedLastTurn,
        sinceLastClipMs: Date.now() - clips.lastPlayedAt(),
        heavy: heavy(),
      });
      playedLastTurn = text !== null && clips.playClip(text);
      if (!playedLastTurn) return;
      openerPlayedAt = Date.now();
      log.info({ text: replyForLog(text) }, 'turn opening clip played');
    }, waitMs);
  };
  session.on('agent_state_changed', onState);
  session.on('user_state_changed', onUserState);
  session.on(CRISIS_GATE_SIGNAL, onCrisisDecision);
  return () => {
    cancel();
    session.off('agent_state_changed', onState);
    session.off('user_state_changed', onUserState);
    session.off(CRISIS_GATE_SIGNAL, onCrisisDecision);
  };
}
