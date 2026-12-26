/**
 * "Ohh!" when they bring up someone he remembers (MEMORY_RECOGNITION_SOUND=off|shadow|on).
 *
 * A friend who hears a name from an earlier talk lights up before they answer:
 * "Ohh! Jen!" The memory is there already (memory-recall-hook.ts loads the
 * caller's facts at call start); this gives it a sound. When the caller's turn
 * names the subject of a remembered fact (a person, pet or place: a proper
 * name, matched case-sensitively as a whole word), the early turn opener
 * (turn-opening-sound.ts) plays one of Seth's kept recognition takes
 * (VOICED_TAKES.recognition, "Ohh!", "Oh, mm!") in place of its "Mm".
 *
 * Kept rare and safe: once per name and at most MAX_PER_CALL a call; never on
 * a turn the crisis recall skip holds (the hook returns before noting it);
 * never on hard or grave news, a laugh, or a grave call (earlyOpeningClip);
 * and only where the early opener would have played a sound anyway, so it
 * inherits its spacing, the pause hold and SOUND_CONDUCTOR. Off: nothing is
 * noted or played. Shadow: MEMORY_RECOGNITION_SOUND logs each opener it would
 * have changed and the "Mm" plays as before. Names are never logged.
 *
 * @module agents/integrations/recognition-sound
 */

import { flagModeOf, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { VOICED_TAKES } from '../shared/reaction-clips.js';

const log = createLogger({ module: 'RecognitionSound' });

/** Recognition sounds a call can have; one per name. */
export const MAX_PER_CALL = 2;

/** Calls kept in memory; the oldest goes first. */
const MAX_CALLS = 500;

/** Capitalized words that are rarely a remembered person, pet or place. */
const NOT_A_NAME = new Set(['user', 'caller', 'ferni', 'i', 'me', 'you', 'god', 'mom', 'dad']);

/** Names that are also everyday words: only counted when not opening a sentence ("Will you..."). */
const EVERYDAY = new Set(
  'will mark grace hope joy may june april august rose art bill frank faith sunny buddy max sky'.split(
    ' '
  )
);

export function recognitionSoundMode(env: Env = process.env): 'off' | 'shadow' | 'on' {
  return flagModeOf('MEMORY_RECOGNITION_SOUND', env);
}

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The first remembered proper name the caller's words contain, or null. */
export function rememberedNameIn(transcript: string, entities: readonly string[]): string | null {
  for (const raw of entities) {
    const name = raw.trim();
    if (name.length < 3 || !/^\p{Lu}/u.test(name) || NOT_A_NAME.has(name.toLowerCase())) continue;
    const at = new RegExp(`(^|[^\\p{L}])${escape(name)}(?![\\p{L}])`, 'u').exec(transcript);
    if (!at) continue;
    const before = transcript.slice(0, at.index + at[1].length).trimEnd();
    const opensSentence = before === '' || /[.!?]$/.test(before);
    if (EVERYDAY.has(name.toLowerCase()) && opensSentence) continue;
    return name;
  }
  return null;
}

interface CallState {
  named: Set<string>;
  thisTurn: boolean;
}

const calls = new Map<string, CallState>();

function callState(sessionId: string): CallState {
  let s = calls.get(sessionId);
  if (s) calls.delete(sessionId); // re-insert: most recent last
  s ??= { named: new Set(), thisTurn: false };
  calls.set(sessionId, s);
  if (calls.size > MAX_CALLS) calls.delete(calls.keys().next().value as string);
  return s;
}

/** The caller's words so far this turn (interim or final): note a remembered name in them. */
export function noteRecognition(
  sessionId: string,
  transcript: string,
  facts: ReadonlyArray<{ entity: string }>,
  env: Env = process.env
): void {
  if (recognitionSoundMode(env) === 'off') return;
  const s = callState(sessionId);
  if (s.thisTurn || s.named.size >= MAX_PER_CALL) return;
  const name = rememberedNameIn(transcript, [...new Set(facts.map((f) => f.entity))]);
  if (!name || s.named.has(name.toLowerCase())) return;
  s.named.add(name.toLowerCase());
  s.thisTurn = true;
}

/** The agent started replying: the next words belong to a new caller turn. */
export function newRecognitionTurn(sessionId: string): void {
  const s = calls.get(sessionId);
  if (s) s.thisTurn = false;
}

/**
 * The early opener's takes for this turn: the recognition takes rendered for
 * this voice (or the plain "Oh" clip), or none. Taken once a turn. In shadow,
 * logs the opener it would have changed and returns none.
 */
export function recognitionTakes(
  sessionId: string,
  personaId: string,
  cached: (text: string, personaId: string) => ArrayBuffer | null | undefined,
  env: Env = process.env
): readonly string[] {
  const mode = recognitionSoundMode(env);
  const s = calls.get(sessionId);
  if (mode === 'off' || !s?.thisTurn) return [];
  s.thisTurn = false;
  log.info({ sessionId, mode, nth: s.named.size }, 'MEMORY_RECOGNITION_SOUND');
  if (mode === 'shadow') return [];
  const takes = VOICED_TAKES.recognition.filter((t) => cached(t, personaId));
  return takes.length > 0 ? takes : ['Oh'];
}
