/**
 * A cheer for a win, a lean-in for a story (MOMENT_SOUNDS=off|shadow|on).
 *
 * The early turn opener (turn-opening-sound.ts) answers good news with a
 * plain "Oh" or "Whoa" and a story with "Mm". A friend does more: "Ayyy!"
 * when you got the job, "Ooooh." or a mock "dun, dun, dunnn" when you say
 * "you won't believe who showed up", a sung "happy birthday to youuu!" when
 * it's their birthday today. With this flag on, those moments play a
 * MOMENT_TAKES take (reaction-clips.ts) in the persona's own voice.
 *
 * Kept rare and safe: MAX_PER_CALL a call; only on a turn the early opener
 * would have opened anyway (its spacing, pause hold and SOUND_CONDUCTOR
 * apply); never on grief, hard news, a laugh or a grave call
 * (earlyOpeningClip); "guess what" alone is not a win, since bad news opens
 * that way too. And skipped on any doubt (momentHeld): a hard moment anywhere
 * on the call (callHadHardMoment, the same whole-call read casual depth uses),
 * a grave, venting or leaving turn, the call ending, or words a cheer must
 * never meet ("finally done with it all", a letter for the family, an
 * accident, being grabbed or left, "all alone"). The crisis pattern layer reads
 * some of those as nothing, so this list is deliberately wide. The takes are candidates Seth has not rated yet, rendered only
 * while the flag is on (voicedTakeTexts); a take not yet rendered for the
 * voice is skipped, and with none ready the opener keeps its own clip. Off:
 * nothing changes. Shadow: MOMENT_SOUNDS logs each opener it would change.
 *
 * @module agents/integrations/moment-sounds
 */

import { flagModeOf, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { callerVenting } from '../personas/turn-extras.js';
import { getCachedAudioForPersona } from '../shared/conversational-audio-cache.js';
import { leavingNow } from '../shared/call-farewell.js';
import { MOMENT_TAKES } from '../shared/reaction-clips.js';
import { presenceCallEnding } from './presence-closing.js';
import { callHadHardMoment, callIsGrave, sessionIsGrave } from './presence-heavy.js';

const log = createLogger({ module: 'MomentSounds' });

/** Moment sounds a call can have. */
const MAX_PER_CALL = 2;

/** Calls kept in memory; the oldest goes first. */
const MAX_CALLS = 500;

/**
 * News they're proud of. Not "guess what" or "pregnant": either can open hard news. Not
 * "finally done/finished", "got in" or "i passed": each opens hard news too. "won" never
 * matches "won't" (the apostrophe is a word boundary).
 */
const WIN =
  /\b(?:got the job|got (?:engaged|accepted|the offer)|got into (?:college|uni|university|grad school|med school|law school|the program)|promoted|promotion|(?:we|i) won(?![\w'’])|passed (?:my|the) (?:exam|test|bar|driving test)|nailed it|crushed it|i did it|finally did it|so proud)\b/i;

/** A story turning: the caller sets up a reveal. Not "out of nowhere": violence opens that way. */
const STORY =
  /\b(?:you won'?t believe|you'?ll never guess|guess who|plot twist|(?:so )?get this|spill(?:ed)? the tea|the tea is|and then (?:she|he|they) (?:said|walked|showed|told))\b/i;

/**
 * Words no cheer or lean-in may meet, whatever else the turn says: an ending, a goodbye
 * letter, giving things away, harm, an accident, being left, being alone, a loss.
 */
const DOUBT =
  /\b(?:done with (?:it|everything|all|life|this)|it all\b|letter (?:for|to)|goodbye|good-?bye|give (?:it|everything|my|all)\b|giving (?:it|everything|my|all)\b|away for good|for good|(?:won'?t|wont|not|never) (?:make it|be (?:around|here))|make it through|accident|crash|passed out|fainted|hospital|ambulance|hurt|injur|bleed|blood|grabbed|shoved|pushed me|hit me|attack|assault|abus|rape|threat|did to me|leaving me|left me|broke up|divorc|alone|lonely|nobody|no one|died|dead|death|funeral|memorial|passed away|cancer|diagnos|sick|fired|laid off|lost (?:my|the|our)|pills|overdose|kill|suicid|die\b|end it|can'?t (?:go on|do this|take it)|scared|afraid|crying|cried|police|cops|arrest|evict|homeless)/i;

/**
 * No moment sound on any doubt: these words, a grave, venting or leaving turn, or (with the
 * session) a grave or ending call or a hard moment anywhere on it. The words are read apart
 * from the session: its history may not hold the turn being answered yet.
 */
function momentHeld(transcript: string, session?: object): boolean {
  if (DOUBT.test(transcript) || callerVenting(transcript) || leavingNow(transcript)) return true;
  if (callIsGrave(undefined, [transcript])) return true;
  if (!session) return false;
  return sessionIsGrave(session) || callHadHardMoment(session) || presenceCallEnding(session);
}

/** Their birthday is today (not "my birthday is next week"). */
const BIRTHDAY =
  /\b(?:it'?s my birthday|my birthday(?: is)? today|today(?: is|'s) my birthday|i turn(?:ed)? \d+ today)\b/i;

type Moment = keyof typeof MOMENT_TAKES;

function momentSoundMode(env: Env): 'off' | 'shadow' | 'on' {
  return flagModeOf('MOMENT_SOUNDS', env);
}

/** Which moment these words are, or null. A birthday outranks a win, a win a story. */
function momentOf(transcript: string): Moment | null {
  if (BIRTHDAY.test(transcript)) return 'birthday';
  if (WIN.test(transcript)) return 'win';
  return STORY.test(transcript) ? 'story' : null;
}

const played = new Map<string, number>();

function countFor(sessionId: string): number {
  const n = played.get(sessionId) ?? 0;
  played.delete(sessionId); // re-insert: most recent last
  played.set(sessionId, n);
  if (played.size > MAX_CALLS) played.delete(played.keys().next().value as string);
  return n;
}

/**
 * The early opener's takes for the caller's words: the moment's takes rendered
 * for this voice, or none (always none when momentHeld; pass the session so the
 * whole call is read). Each non-empty answer spends one of the call's
 * MAX_PER_CALL. In shadow, logs the opener it would have changed and returns none.
 */
export function momentTakes(
  sessionId: string,
  transcript: string,
  personaId: string,
  cached: (text: string, personaId: string) => ArrayBuffer | null | undefined,
  { env = process.env, session }: { env?: Env; session?: object } = {}
): readonly string[] {
  const mode = momentSoundMode(env);
  if (mode === 'off') return [];
  const moment = momentOf(transcript);
  if (!moment || momentHeld(transcript, session) || countFor(sessionId) >= MAX_PER_CALL) return [];
  const ready = (t: string): boolean => mode === 'shadow' || cached(t, personaId) != null;
  const takes = MOMENT_TAKES[moment].filter(ready);
  if (takes.length === 0) return [];
  played.set(sessionId, (played.get(sessionId) ?? 0) + 1);
  log.info({ sessionId, mode, moment }, 'MOMENT_SOUNDS');
  return mode === 'on' ? takes : [];
}

/** The early opener's `momentTakes` for one call: reads this session, this voice's cached takes. */
export function momentTakesFor(
  sessionId: string,
  session: object,
  personaId: () => string,
  cached: (
    text: string,
    personaId: string
  ) => ArrayBuffer | null | undefined = getCachedAudioForPersona
): (transcript: string) => readonly string[] {
  return (said) => momentTakes(sessionId, said, personaId(), cached, { session });
}
