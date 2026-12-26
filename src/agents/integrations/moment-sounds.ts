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
 * that way too. The takes are candidates Seth has not rated yet, rendered only
 * while the flag is on (voicedTakeTexts); a take not yet rendered for the
 * voice is skipped, and with none ready the opener keeps its own clip. Off:
 * nothing changes. Shadow: MOMENT_SOUNDS logs each opener it would change.
 *
 * @module agents/integrations/moment-sounds
 */

import { flagModeOf, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { MOMENT_TAKES } from '../shared/reaction-clips.js';

const log = createLogger({ module: 'MomentSounds' });

/** Moment sounds a call can have. */
const MAX_PER_CALL = 2;

/** Calls kept in memory; the oldest goes first. */
const MAX_CALLS = 500;

/** News they're proud of. Not "guess what" or "pregnant": either can open hard news. */
const WIN =
  /\b(?:got the job|got (?:engaged|accepted|in|the offer)|promoted|promotion|we won|i won|i passed|passed (?:my|the) (?:exam|test|bar)|nailed it|crushed it|i did it|finally (?:did it|finished|done)|so proud)\b/i;

/** A story turning: the caller sets up a reveal. */
const STORY =
  /\b(?:you won'?t believe|you'?ll never guess|guess who|plot twist|out of nowhere|(?:so )?get this|spill(?:ed)? the tea|the tea is|and then (?:she|he|they) (?:said|walked|showed|told))\b/i;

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
 * for this voice, or none. Each non-empty answer spends one of the call's
 * MAX_PER_CALL. In shadow, logs the opener it would have changed and returns none.
 */
export function momentTakes(
  sessionId: string,
  transcript: string,
  personaId: string,
  cached: (text: string, personaId: string) => ArrayBuffer | null | undefined,
  env: Env = process.env
): readonly string[] {
  const mode = momentSoundMode(env);
  if (mode === 'off') return [];
  const moment = momentOf(transcript);
  if (!moment || countFor(sessionId) >= MAX_PER_CALL) return [];
  const takes = MOMENT_TAKES[moment].filter((t) => mode === 'shadow' || cached(t, personaId));
  if (takes.length === 0) return [];
  played.set(sessionId, (played.get(sessionId) ?? 0) + 1);
  log.info({ sessionId, mode, moment }, 'MOMENT_SOUNDS');
  return mode === 'on' ? takes : [];
}
