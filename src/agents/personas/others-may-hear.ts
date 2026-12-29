/**
 * OTHERS_MAY_HEAR=on (off by default): when someone besides the caller may be
 * hearing the call, Ferni keeps the private things he remembers to himself
 * until the caller raises them. A friend would not bring up your diagnosis,
 * your debt or your breakup while your kids are in the car.
 *
 * Three signals put a call in this state:
 * - voice: the speaker-change detector heard a different voice, above its own
 *   confidence threshold (user-identification-handler.ts), or the caller
 *   tapped "Someone new" on the web prompt (speaker-check.ts). A voice signal
 *   lasts VOICE_WINDOW_MS from the last time it was heard; "Still me" ends it;
 * - said: the caller's own words ("you're on speaker", "I'm in the car with
 *   the kids", "my mom is listening"), until they say it's just them again;
 * - guests: room-guests.ts has someone in the room (ROOM_GUESTS or
 *   NAME_GUEST_NAMES_OWNER).
 *
 * While it holds, each reply gets one note: no health, money, relationship,
 * family trouble or hard times from memory unless the caller brings it up on
 * this call, and never limits safety (the note says so). Never once crisis risk is noted on the
 * call (`careful` is exits-held.ts's `held`): crisis guidance owns those replies.
 * Only a note: memory recall itself is unchanged.
 *
 * Phrase matching is whole words (AGENTS.md: classifiers on user text).
 *
 * @module agents/personas/others-may-hear
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { hasGuests, sessionIdOf } from './room-guests.js';

const log = createLogger({ module: 'OthersMayHear' });

function othersMayHearEnabled(env: Env = process.env): boolean {
  return flagOn('OTHERS_MAY_HEAR', env);
}

/** A different voice keeps the call careful this long after it was last heard. */
const VOICE_WINDOW_MS = 10 * 60_000;

/** The reply note. No em dashes or ellipses (speech-markup-notes.ts). */
const OTHERS_MAY_HEAR_NOTE =
  '[Someone else may be able to hear this call. From what you remember about them, bring up nothing private, like health, money, relationships, family trouble or hard times, unless they raise it themselves on this call. Keep anything you recall light and general, and never say why. This never limits safety: if they may be at risk, still check on them, and you can ask if they can talk privately.]';

/** "You're on speaker", "I'm in the car with the kids", "my mom is listening". */
const OTHERS_SAID = new RegExp(
  [
    String.raw`\b(?:you['’]?re|you are|i['’]?ve got you|i have you|i['’]?ve put you|i put you)\s+on\s+(?:the\s+)?speaker(?:\s*phone)?\b`,
    String.raw`\bon\s+speaker\s*phone\b`,
    String.raw`\b(?:i['’]?m|i am|we['’]?re|we are)\s+in\s+the\s+car\s+with\b`,
    String.raw`\b(?:the|my|our)\s+(?:kids|children|family|parents|mom|mum|dad|wife|husband|partner|roommates?|friends?)\s+(?:is|are|can)\s+(?:here|listening|hear(?:ing)?\s+(?:you|this|us)|in\s+the\s+car)\b`,
    String.raw`\b(?:everyone|everybody|they)\s+can\s+hear\s+you\b`,
    String.raw`\bwe\s+can\s+(?:all\s+)?hear\s+you\b`,
    String.raw`\bi['’]?m\s+not\s+alone\b`,
  ].join('|'),
  'iu'
);

/** "It's just me now", "I'm alone now", "you're off speaker". */
const ALONE_SAID = new RegExp(
  [
    String.raw`\bit['’]?s\s+just\s+(?:me|us\s+two)\s+(?:now|again)\b`,
    String.raw`\bjust\s+me\s+now\b`,
    String.raw`\bi['’]?m\s+(?:alone|by\s+myself|on\s+my\s+own)\s+now\b`,
    String.raw`\b(?:you['’]?re|you are)\s+off\s+(?:the\s+)?speaker(?:\s*phone)?\b`,
    String.raw`\b(?:they|everyone|everybody)\s+(?:left|(?:are|['’]re)\s+gone|went\s+(?:home|inside|out))\b`,
  ].join('|'),
  'iu'
);

/** What the caller's words say about who can hear: others, alone, or nothing. */
function heardFromWords(words: string): 'others' | 'alone' | null {
  if (ALONE_SAID.test(words)) return 'alone';
  if (OTHERS_SAID.test(words)) return 'others';
  return null;
}

interface CallState {
  /** When a different voice was last heard (detector or "Someone new"). */
  voiceAt: number | null;
  /** The caller said others can hear, and hasn't said they're alone since. */
  said: boolean;
  /** The note was on for the last turn (to log changes once). */
  on: boolean;
}

const calls = new Map<string, CallState>();
const MAX_CALLS = 500;

function stateOf(sessionId: string): CallState {
  let call = calls.get(sessionId);
  if (!call) {
    if (calls.size >= MAX_CALLS) calls.delete(calls.keys().next().value as string);
    call = { voiceAt: null, said: false, on: false };
    calls.set(sessionId, call);
  }
  return call;
}

/** The detector heard a different voice. Counts only above the detector's own threshold. */
export function noteOtherVoice(
  sessionId: string,
  confidence: number,
  threshold: number,
  now = Date.now()
): void {
  if (!(confidence > threshold)) return;
  stateOf(sessionId).voiceAt = now;
}

/** The caller's tap on the "Someone new?" prompt. */
export function noteSpeakerAnswer(
  sessionId: string,
  answer: 'still_me' | 'someone_new',
  now = Date.now()
): void {
  stateOf(sessionId).voiceAt = answer === 'someone_new' ? now : null;
}

export function forgetCall(sessionId: string): void {
  calls.delete(sessionId);
}

/** Why the call is careful now, or null. Updates from the caller's words first. */
function othersMayHear(
  sessionId: string,
  words: string,
  now = Date.now()
): 'voice' | 'said' | 'guests' | null {
  const call = stateOf(sessionId);
  const heard = words ? heardFromWords(words) : null;
  if (heard === 'others') call.said = true;
  if (heard === 'alone') {
    call.said = false;
    call.voiceAt = null;
  }
  if (call.voiceAt !== null && now - call.voiceAt >= VOICE_WINDOW_MS) call.voiceAt = null;
  if (call.said) return 'said';
  if (call.voiceAt !== null) return 'voice';
  return hasGuests(sessionId) ? 'guests' : null;
}

/**
 * This reply's note, or ''. Empty when the flag is off, once crisis risk is noted on the call
 * (`careful`), or when no one else may hear.
 */
export function othersMayHearNote(
  session: object,
  words: string,
  options: { careful?: boolean; env?: Env; now?: number } = {}
): string {
  if (!othersMayHearEnabled(options.env)) return '';
  const sessionId = sessionIdOf(session);
  if (!sessionId) return '';
  const why = othersMayHear(sessionId, words, options.now);
  const call = stateOf(sessionId);
  if ((why !== null) !== call.on) {
    call.on = why !== null;
    log.info({ sessionId, reason: why ?? 'clear' }, `OTHERS_MAY_HEAR ${call.on ? 'on' : 'off'}`);
  }
  return why !== null && options.careful !== true ? OTHERS_MAY_HEAR_NOTE : '';
}
