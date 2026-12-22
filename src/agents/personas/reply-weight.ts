/**
 * LIGHT_REPLY_WEIGHT=on: the "fit the moment" line asks for a friend's weight, not a speech.
 *
 * Offline next-turn-vs-human, 2026-12-22 (182 friend-to-friend moments, 728 blind verdicts,
 * #6093): the real friend won 79%, and 82% of Ferni's replies carried an AI tell. The commonest
 * were a register too earnest or dramatic for the moment (136 of 182 moments; friend win 92% with
 * it, 63% without) and several ideas stacked in one turn (104; 91% vs 71%). Median words: Ferni 18,
 * the friend 7. FIT_THE_MOMENT (turn-shape.ts) asked for "the feeling it deserves" on anything that
 * matters, with "a sentence or two" as the usual length.
 *
 * On, the line keeps what worked (a quick reaction to a passing remark, a real answer to a
 * question, talk about himself when asked) and changes the weight: match their tone, under-react
 * rather than gush, one idea per reply, a few words to a sentence. No example phrases, because the
 * model repeats examples word for word.
 *
 * @module agents/personas/reply-weight
 */

import { flagOn, type Env } from '../../config/env-flag.js';

const LENGTH = 'Most replies are a few words to a sentence; go longer only when they asked for it.';

const FIT_LIGHT =
  'How long and what kind of reply is yours to judge from what they just did, the way a good friend on the phone would. ' +
  'Match their weight and tone: a close friend under-reacts far more often than they gush, and stays as casual as they are. ' +
  'A passing remark or a quick yes gets a quick, natural reaction. ' +
  'Anything that matters to them gets a reply about that specific thing, often a few plain words or your own quick take, not a speech about how much it matters. ' +
  'When they ask you something or ask for help, actually answer it; when they ask about you, talk about yourself, something specific. ' +
  'One idea per reply.';

/**
 * The light fit line, or undefined with the flag off (the caller keeps FIT_THE_MOMENT).
 * `learnedLength`: TURN_LENGTH=learned/adaptive says the length itself, so no length sentence.
 */
export function lightFitLine(learnedLength: boolean, env: Env = process.env): string | undefined {
  if (!flagOn('LIGHT_REPLY_WEIGHT', env)) return undefined;
  return learnedLength ? FIT_LIGHT : `${FIT_LIGHT} ${LENGTH}`;
}
