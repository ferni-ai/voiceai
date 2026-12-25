/**
 * Is this turn about anything remembered, or only small talk? (ONE_STORE_VECTORS)
 *
 * The turn's nearest fact has to be nearer than the nearest line of small talk, by a margin that
 * grows with the store: the more facts there are, the closer some fact comes to anything said.
 * One fixed margin was too strict for a small store, which is what every new caller has.
 *
 * Tuned so that about one small-talk line in ten still brings a fact up.
 *
 * @module memory/recall/small-talk-gate
 */
export interface SmallTalkGate {
  /** Lines about nothing, embedded beside the facts. */
  lines: readonly string[];
  /** True when the best fact beats the best line by enough, for a store of this many facts. */
  clears: (margin: number, facts: number) => boolean;
}

// prettier-ignore
const SMALL_TALK = [
  'Okay.', 'Sounds good to me.', 'Thanks for asking.', 'That makes sense.',
  'Let me think about that.', 'Alright then.', 'Hello there.', 'Mm-hmm.', 'Got it.', 'Sure thing.',
  'No worries.', 'Hang on a sec.', 'Uh, yeah.', 'Cool.', 'I see.', 'Fair enough.', 'Totally.',
  'For sure.', 'Hmm.', 'Okay, go on.', 'Bye for now.', "What's up?", 'Not bad, you?',
  'Pretty good.', 'Same old.', 'Just chilling.', 'Oops, sorry.', 'Can you repeat that?',
  'One moment.', 'Never mind that.', 'Ha, nice one.', 'Exactly.', 'Really?', 'Is that so?',
  'Gotcha.', 'Yep.', 'Nope.', 'Maybe.', 'Okay, thanks.', 'Talk later.',
];

/** Cosine, on gemini-embedding-001 at 768 numbers; another model needs its own. */
const PER_LOG_FACT = 0.01;
const ALLOWANCE = 0.036;

export const smallTalkGate: SmallTalkGate = {
  lines: SMALL_TALK,
  clears: (margin, facts) => margin >= PER_LOG_FACT * Math.log(facts) - ALLOWANCE,
};
