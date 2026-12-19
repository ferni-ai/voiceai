/**
 * Token, bigram, and trigram lexicons for the <10ms fast-lane feature extractor.
 *
 * @module agents/model-provider/fast-lane-lexicon
 */

const wordSet = (s: string): ReadonlySet<string> => new Set(s.trim().split(/\s+/));
const phraseSet = (s: string): ReadonlySet<string> =>
  new Set(
    s
      .split('|')
      .map((p) => p.trim())
      .filter(Boolean)
  );

export const PHATIC_WORDS = wordSet(`
  haha hahaha lol ugh yeah yep nope nice cool wow oh hey hi totally honestly
  anyway same true literally right wild crazy definitely morning lovely sunny
  funny great awesome thanks thank
`);

export const ABOUT_FERNI_WORDS = wordSet(`you your you're youre yourself`);

export const TOOL_IMPERATIVES = wordSet(`
  remind play playing pause skip schedule book order call text message email
  add cancel delete search find translate convert calculate define check send
  create update log draft set
`);

export const TOOL_BIGRAMS = phraseSet(
  'look up|put on|throw on|turn on|turn off|turn up|turn down|what time|time is|meaning of'
);
export const TOOL_TRIGRAMS = phraseSet('turn it up|turn it down|time is it');

export const TOOL_DOMAIN_NOUNS = wordSet(`
  reminder reminders timer timers alarm alarms weather forecast rain raining
  snow snowing music song songs playlist spotify podcast volume louder quieter
  calendar appointment meeting note notes list google news score scores stock
  stocks price date directions traffic light lights minutes hours tomorrow
  tonight recipe invite bank balance workout flight hotel restaurant grocery
  groceries
`);

export const TOOL_DOMAIN_BIGRAMS = phraseSet('next week');
export const MEMORY_WORDS = wordSet(`remember forget recall`);
export const MEMORY_BIGRAMS = phraseSet('remind me|save that|write down|remember that');
export const IMPERATIVE_LEADS = phraseSet('can you|could you|would you|will you|help me');
export const NEGATION_WORDS = wordSet(`not never don't dont won't wont isn't isnt aren't arent no`);

export const DISTRESS_WORDS = wordSet(`hopeless worthless emergency funeral`);
export const DISTRESS_BIGRAMS = phraseSet(
  "panic attack|chest pain|heart attack|passed away|feel unsafe|not safe|can't breathe|cant breathe|cannot breathe"
);

export const HIGH_STAKES_WORDS = wordSet(`
  doctor diagnosis symptom symptoms hospital surgery prescription medication
  dosage lawyer lawsuit attorney contract divorce custody mortgage investment
  refinance taxes tax salary resign fired layoff pregnant therapy therapist
  debt bankruptcy
`);

export const EMOTIONAL_WORDS = wordSet(`
  overwhelmed devastated heartbroken terrified panicking panicked depressed
  anxious ashamed guilty lonely betrayed resentment burnout grief crying
  tears breakup argument struggling
`);

export const SOFT_EMOTIONAL_WORDS = wordSet(`crying tears`);

export const JOYFUL_CONTEXT_WORDS = wordSet(`
  happy joy joyful laugh laughing laughed hilarious funny excited amazing
  wonderful proud hike engaged wedding baby promoted won awesome lovely
`);

export const EMOTIONAL_BIGRAMS = phraseSet('broke up|fight with|burnt out');

export const REASONING_WORDS = wordSet(`
  compare comparison tradeoff tradeoffs strategy analyze analysis decide
  dilemma consequences prioritize
`);

export const REASONING_BIGRAMS = phraseSet(
  'should i|what if|explain why|break down|figure out|pros cons'
);
export const REASONING_TRIGRAMS = phraseSet('pros and cons|step by step|help me decide');
export const CORRECTION_BIGRAMS = phraseSet('wait no|wrong one|actually no');
export const CORRECTION_TRIGRAMS = phraseSet("no i meant|that's not what|thats not what");
export const NON_ENTITY_CAPS = wordSet(`I I'm I've I'll I'd Ferni OK TV`);
