/**
 * Audible false-start guard for first-chunk TTS flushing and first-audio release.
 *
 * Prevents two concrete causes of audible <=2-word false starts (e.g. Turn 4
 * "Ugh, puppy" followed by "At least Biscuit has good taste."):
 * 1. Text-side: holds <=2-word non-terminal interjection/reaction fragments
 *    ("Ugh, puppy, ", "Ugh, puppy ") for the completing clause/sentence instead
 *    of pushing a micro-fragment to Cartesia with `max_buffer_delay_ms: 0`.
 * 2. Audio-side: holds the very first PCM frame if the caller has already
 *    resumed speaking (`user_state_changed: speaking`) while the reply was
 *    generating, giving the SDK time to cancel the superseded reply unheard
 *    even when `PAUSE_HOLD` is off.
 *
 * Zero PII logged; bounded waits so a reply can never hang.
 *
 * @module speech/output-control/false-start-guard
 */

import { createLogger } from '../../utils/safe-logger.js';
import { PHONE_HOLD, phoneCallerSpeaking } from './pause-hold.js';

const log = createLogger({ module: 'FalseStartGuard' });

/** Longest first audio may wait for an actively speaking caller to stop or cancel the reply. */
const FALSE_START_HOLD_MAX_MS = 1200;
/** Brief settle window after the caller stops speaking during a held reply so SDK interrupts land. */
const FALSE_START_SETTLE_MS = 150;
const POLL_MS = 25;

const MARKUP = /<[^>]*>|\[[^\]]*\]/g;
const TERMINAL_PUNCTUATION = /[.?!]["'”’)\]]*$/;
const SPOKEN_WORD = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;

const SHORT_OPENING_STARTERS = new Set(
  (
    'ugh oof oh ah aw aww whoa wow wait well man phew yikes hmm hm mm uh um ' +
    'yeah yep yup no nope nah hey hi ok okay right honestly actually sorry'
  ).split(' ')
);

/**
 * True when `prefix` is a tiny (<= 2 spoken words) non-terminal opening fragment
 * led by a reaction/discourse opener ("Ugh, puppy, ", "Ugh, puppy ", "Oh, man, ")
 * that would sound like a false start if sent to TTS alone.
 * Complete sentences ("Friday? ", "Got it. ", "Classic Biscuit. ") are never held.
 */
export function isIncompleteShortOpening(prefix: string): boolean {
  const spoken = prefix.replace(MARKUP, ' ').replace(/\s+/g, ' ').trim();
  if (!spoken || TERMINAL_PUNCTUATION.test(spoken)) return false;
  const tokens = spoken.match(SPOKEN_WORD) ?? [];
  const firstWord = tokens[0];
  if (!firstWord || tokens.length > 2) return false;
  const first = firstWord.toLowerCase().replace(/['’-]/g, '');
  return SHORT_OPENING_STARTERS.has(first);
}

interface SessionEvents {
  on: (event: string, handler: (ev: unknown) => void) => unknown;
  off: (event: string, handler: (ev: unknown) => void) => unknown;
}

export interface FalseStartGuardOptions {
  /** Phone (SIP) caller: apply word-backed speech grace so background line noise cannot wedge audio. */
  phone?: boolean;
  /** Maximum hold duration in ms (default FALSE_START_HOLD_MAX_MS). */
  maxHoldMs?: number;
  /** Brief post-speech settle delay in ms (default FALSE_START_SETTLE_MS). */
  settleMs?: number;
}

interface GuardState {
  callerSpeaking: boolean;
  speakingSince: number | undefined;
  newWordsAt: number | undefined;
  agentSpeaking: boolean;
  detached: boolean;
  waiters: Set<() => void>;
}

const guards = new Map<string, () => Promise<void>>();

async function sleep(ms: number, st: GuardState): Promise<void> {
  if (st.detached) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let wake: (() => void) | undefined;
  try {
    await new Promise<void>((resolve) => {
      wake = resolve;
      st.waiters.add(resolve);
      timer = setTimeout(resolve, ms);
      timer.unref?.();
    });
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    if (wake !== undefined) st.waiters.delete(wake);
  }
}

function isCallerActivelySpeaking(st: GuardState, phone: boolean, now: number): boolean {
  if (!st.callerSpeaking) return false;
  if (!phone) return true;
  return phoneCallerSpeaking(st.callerSpeaking, st.speakingSince, st.newWordsAt, now);
}

/**
 * Wait briefly before releasing the reply's very first PCM frame if the caller
 * is actively speaking right now, so a superseded reply is cancelled unheard
 * instead of leaking a 1-2 word false start.
 */
export async function waitForFalseStartGuard(sessionId: string | undefined): Promise<void> {
  if (!sessionId) return;
  await guards.get(sessionId)?.();
}

/**
 * Attach a lightweight first-audio false-start guard to a live session.
 * Always safe (0 ms cost when caller is quiet); returns a detach cleanup.
 */
export function attachFalseStartGuard(
  session: SessionEvents,
  sessionId: string,
  opts: FalseStartGuardOptions = {}
): () => void {
  const phone = opts.phone === true;
  const maxHoldMs = Math.max(0, opts.maxHoldMs ?? FALSE_START_HOLD_MAX_MS);
  const settleMs = Math.max(0, opts.settleMs ?? FALSE_START_SETTLE_MS);
  const st: GuardState = {
    callerSpeaking: false,
    speakingSince: undefined,
    newWordsAt: undefined,
    agentSpeaking: false,
    detached: false,
    waiters: new Set(),
  };

  const onUserState = (ev: unknown): void => {
    const speaking = (ev as { newState?: string } | undefined)?.newState === 'speaking';
    if (speaking && !st.callerSpeaking) {
      st.speakingSince = Date.now();
      st.newWordsAt = undefined;
    } else if (!speaking) {
      st.speakingSince = undefined;
    }
    st.callerSpeaking = speaking;
  };

  const onAgentState = (ev: unknown): void => {
    st.agentSpeaking = (ev as { newState?: string } | undefined)?.newState === 'speaking';
  };

  const onTranscript = (ev: unknown): void => {
    const text = ((ev as { transcript?: string } | undefined)?.transcript ?? '').trim();
    if (!text || st.agentSpeaking) return;
    st.newWordsAt = Date.now();
  };

  const wait = async (): Promise<void> => {
    if (st.detached || maxHoldMs === 0 || st.agentSpeaking) return;
    const start = Date.now();
    if (!isCallerActivelySpeaking(st, phone, start)) return;

    const effectiveMaxMs =
      phone && st.newWordsAt === undefined ? Math.min(maxHoldMs, PHONE_HOLD.maxMs) : maxHoldMs;
    const deadline = start + effectiveMaxMs;
    while (
      !st.detached &&
      !st.agentSpeaking &&
      Date.now() < deadline &&
      isCallerActivelySpeaking(st, phone, Date.now())
    ) {
      // eslint-disable-next-line no-await-in-loop -- polling live caller speech state
      await sleep(Math.min(POLL_MS, Math.max(1, deadline - Date.now())), st);
    }
    if (!st.detached && !st.agentSpeaking && settleMs > 0) {
      const remaining = deadline - Date.now();
      if (remaining > 0) await sleep(Math.min(settleMs, remaining), st);
    }
    if (st.detached) return;
    const heldMs = Date.now() - start;
    log.info(
      {
        sessionId,
        heldMs,
        callerStillSpeaking: st.callerSpeaking,
        phone,
      },
      'FALSE_START_GUARD_HELD'
    );
  };

  guards.set(sessionId, wait);
  const handlers: Array<[string, (ev: unknown) => void]> = [
    ['user_state_changed', onUserState],
    ['agent_state_changed', onAgentState],
    ['user_input_transcribed', onTranscript],
  ];
  for (const [event, handler] of handlers) session.on(event, handler);

  return () => {
    st.detached = true;
    for (const wake of [...st.waiters]) wake();
    st.waiters.clear();
    if (guards.get(sessionId) === wait) guards.delete(sessionId);
    for (const [event, handler] of handlers) session.off(event, handler);
  };
}
