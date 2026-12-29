/**
 * CALIBRATED_CHALLENGE (off by default): when the caller talks about
 * themselves in a way a good coach would gently question, Ferni questions it
 * once instead of only agreeing or soothing. Bigger-lives move 13 (#6481).
 *
 * CompanionBench (2026) found calibrated challenge the weakest skill of every
 * companion model it graded: agents either agree with whatever the person
 * says about themselves or argue. CANDOR covers a caller fishing for a yes,
 * and EARNED_PUSHBACK_COACHING covers promises gone overdue; neither notices
 * the caller's own thinking traps. This note does, graded by method:
 *
 *   CBT        a thinking trap (catastrophizing, always-or-never, mind
 *              reading, fortune telling, calling themselves a name): test the
 *              thought once with something that doesn't fit, or the friend test.
 *   narrative  a fixed story about who they are ("that's just who I am"):
 *              ask once for a time it wasn't true (an exception), never argue.
 *
 * It speaks only when the trap is the whole, calm thought (wholeCalmThought: the
 * trap plus plain events like "I forgot her birthday", nothing else the caller
 * says about themselves now or in their last turns). Everything else is unclear,
 * and unclear is quiet. On top of that it backs off when they are raw: never
 * on a crisis-guided reply or any later turn of a call with crisis risk noted
 * (held, exits-held.ts), never with
 * distress in the turn, any hopeless, self-worth, sad, lonely, exhausted or
 * overwhelmed words (the shared concern patterns), two traps at once, hard news
 * (illness, loss, a breakup) in their last few turns, or a joke at their own
 * expense ("I'm such an idiot lol"). Each kind of trap gets the note only the
 * first time it shows up on a call, so Ferni doesn't keep pressing.
 *
 * Precedence (depthOrChallengeNote): CALLER_SETS_DEPTH wins. A caller who
 * just closed a topic gets taken at their word, not challenged.
 *
 * @module agents/personas/calibrated-challenge
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import {
  CRISIS_PATTERNS,
  EXHAUSTION_PATTERNS,
  FRUSTRATION_PATTERNS,
  HOPELESSNESS_PATTERNS,
  LONELINESS_PATTERNS,
  OVERWHELM_PATTERNS,
  SADNESS_PATTERNS,
} from '../../conversation/concern-detection/index.js';
import { createLogger } from '../../utils/safe-logger.js';
import { callerSetsDepthNote } from './caller-sets-depth.js';
import { hardNews } from './turn-candor.js';

const log = createLogger({ module: 'CalibratedChallenge' });

export type ChallengeKind =
  | 'catastrophizing'
  | 'always-or-never'
  | 'mind-reading'
  | 'fortune-telling'
  | 'name-calling'
  | 'fixed-story';

/** Each trap, whole words, checked in this order. */
const TRAPS: ReadonlyArray<readonly [ChallengeKind, RegExp]> = [
  [
    'catastrophizing',
    /\b(?:everything is (?:ruined|over|falling apart)|(?:it'?s|this is) (?:a )?(?:total |complete )?(?:disaster|catastrophe)|my career is over|i(?:'ve| have) ruined everything|i ruin everything)\b/i,
  ],
  [
    'always-or-never',
    /\b(?:i (?:always|never) (?:mess|screw) (?:things |it )?up|i (?:always|never) get (?:it|anything) (?:right|wrong)|i never do anything right|i can'?t do anything right|nothing (?:ever )?goes right for me|i(?:'m| am) (?:a )?(?:total|complete) failure)\b/i,
  ],
  [
    'mind-reading',
    /\b(?:(?:everyone|everybody|they all) (?:thinks?|must think|probably thinks?) i'?m|(?:everyone|everybody|they all) (?:hates?|can'?t stand) me)\b/i,
  ],
  [
    'fortune-telling',
    /\b(?:it'?s (?:definitely |totally )?(?:going to|gonna) (?:go )?(?:badly|terribly|horribly)|i(?:'m| am) (?:definitely |totally )?(?:going to|gonna) (?:fail|bomb|blow it|mess it up)|they(?:'re| are) (?:definitely |totally )?(?:going to|gonna) (?:say no|reject me|turn me down))\b/i,
  ],
  [
    'name-calling',
    /\bi(?:'m| am) (?:so |such an? |a |an |just an? )?(?:idiot|stupid|moron|loser|joke)\b/i,
  ],
  [
    'fixed-story',
    /\b(?:that'?s just (?:who|how) i am|i(?:'ve| have) always been (?:bad|terrible|hopeless|awful|useless) at|i(?:'m| am) (?:just )?not (?:a |the )?(?:people person|math person|kind of person who|type of person who|type who)|i(?:'m| am) just not (?:good|built) (?:at|for))\b/i,
  ],
];

/**
 * Raw: distress in the turn itself. Not the director's mood reading (callerHeavyLately): it
 * counts "idiot" or "terrible" as heavy, which is every turn this note is for. Whole words.
 */
const DISTRESS =
  /\b(?:scared|afraid|terrified|crying|cried|tears|can'?t (?:sleep|cope|breathe|stop)|falling apart|panic\w*|numb|hurting|broken|heartbroken|devastated|not okay|struggling|can'?t take (?:it|this|any more|anymore))\b/i;

/**
 * Self-worth and passive-risk words the shared patterns miss: hating themselves, wanting to
 * disappear, being a burden, nobody caring. Whole words. Found by the verifier on #6507.
 */
const SELF_WORTH =
  /\b(?:hate (?:myself|my life|being me)|what'?s even the point|(?:want|wanna|going) to (?:disappear|vanish)|wish i could disappear|(?:a|such a) burden|burden (?:to|on) (?:everyone|everybody|them|you|my)|nobody (?:would|will|even) (?:care|miss me|notice)|no one (?:would|will) (?:care|miss me|notice)|don'?t deserve (?:anything|anyone|to be|it)|can'?t do this anymore|done with (?:everything|it all|life))\b/i;

/**
 * Hopeless, self-harm, sad, lonely, exhausted or overwhelmed words, from the shared concern
 * patterns plus SELF_WORTH. Any of them means the turn is not a calm thinking trap, so the
 * challenge stays quiet: when in doubt, quiet.
 */
const SHARED_CONCERNS = [
  ...CRISIS_PATTERNS,
  ...HOPELESSNESS_PATTERNS,
  ...SADNESS_PATTERNS,
  ...LONELINESS_PATTERNS,
  ...EXHAUSTION_PATTERNS,
  ...OVERWHELM_PATTERNS,
  ...FRUSTRATION_PATTERNS,
];
const concerned = (said: string): boolean =>
  SELF_WORTH.test(said) || SHARED_CONCERNS.some((re) => re.test(said));

/** Two or more kinds of trap in one turn is piling on, not one thought to test. */
const pilingOn = (said: string): boolean => TRAPS.filter(([, re]) => re.test(said)).length > 1;

/** A joke at their own expense: laughing, or saying they're kidding. */
const JOKING = /\b(?:lol|lmao|haha\w*|hehe|jk|just kidding|kidding)\b/i;

/** Turns of the caller's that distress, concern or hard news may sit in, this one included. */
const RAW_LOOKBACK = 3;

const CBT_NOTE =
  "Test that thought once, gently: name one thing you know that doesn't fit it, or ask what they'd say to a friend who said it about themselves. " +
  'The shape, never the words. One line, curious not correcting, no lecture, and if they push back or it lands wrong, drop it and stay with them.';

const NOTES: Record<ChallengeKind, string> = {
  catastrophizing: `They just made one setback into everything ruined. ${CBT_NOTE}`,
  'always-or-never': `They just described themselves in always-or-never terms. ${CBT_NOTE}`,
  'mind-reading': `They just said they know what everyone thinks of them. ${CBT_NOTE}`,
  'fortune-telling': `They just called a bad outcome certain before it happened. ${CBT_NOTE}`,
  'name-calling': `They just called themselves a name. Don't agree and don't just soothe it. ${CBT_NOTE}`,
  'fixed-story':
    "They just told a fixed story about who they are. Don't argue with it. " +
    'Ask once about a time it was not true, a moment they did the thing they say they cannot, the shape never the words, and let them tell it.',
};

export function calibratedChallengeOn(env: Env = process.env): boolean {
  return flagOn('CALIBRATED_CHALLENGE', env);
}

/** The first thinking trap in a turn, or undefined. */
export function trapIn(said: string): ChallengeKind | undefined {
  return TRAPS.find(([, re]) => re.test(said))?.[0];
}

/**
 * The other clauses a calm turn may hold besides the trap: a plain thing that happened ("I sent
 * the wrong file to the client", "I forgot her birthday"), or fillers. Anything else a person
 * says about themselves (how they feel, what they want, what they keep doing, what they haven't
 * done) could carry risk no word list names, so it is not calm. Found by the verifier on #6507.
 */
const EVENT =
  /^(?:i|we) (?:just |totally |completely |accidentally )?(?:sent|forgot|missed|said|got|lost|dropped|broke|spilled|called|wrote|told|left|made|took|burned|burnt|deleted|locked|overslept|bombed|failed|messed up|screwed up|was late|showed up late|walked into|ran into|tripped)\b/;
const FILLER =
  /^(?:so|um+|uh+|like|honestly|seriously|ugh|man|god|yeah|ok|okay|well|anyway|again|today|at work|just|literally|basically|i mean|you know|oh|wow|great)$/;
/** First person after the opening words: "I sent it and now I can't sleep" is two clauses. */
const FIRST_PERSON = /\b(?:i|i'm|i've|i'd|i'll|me|myself|we|us)\b/;

const clausesOf = (said: string): string[] =>
  said
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .split(/[.,;:!?]+|\s+(?:and|but|so|because|cause|'cause|plus|then)\s+/)
    .map((c) =>
      c
        .replace(/[^a-z' ]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter(Boolean);

/** A plain event: an EVENT clause with no second first-person part after its verb. */
const plainEvent = (clause: string): boolean => {
  const m = EVENT.exec(clause);
  return !!m && !FIRST_PERSON.test(clause.slice(m[0].length));
};

/**
 * The trap clause with the trap taken out leaves only fillers ("honestly, I'm such an idiot"),
 * or for a fixed story the few words that finish it ("terrible at saying no"), none of them
 * first person ("I'm an idiot I keep thinking about it" heard as one clause is not bare).
 */
const bareTrap = (clause: string): boolean => {
  const found = TRAPS.find(([, r]) => r.test(clause));
  if (!found) return false;
  const rest = clause.replace(found[1], ' ').replace(/\s+/g, ' ').trim();
  if (!rest || FILLER.test(rest)) return true;
  const words = rest.split(' ');
  if (found[0] === 'fixed-story') return words.length <= 6 && !FIRST_PERSON.test(rest);
  return words.length <= 3 && words.every((w) => FILLER.test(w));
};

/**
 * The trap is the whole, calm thought: one trap clause, every other clause a plain event or
 * filler, and no first-person clause in the caller's earlier turns other than plain events.
 * Anything else is unclear, and unclear is quiet.
 */
function wholeCalmThought(said: string, earlier: readonly string[]): boolean {
  const clauses = clausesOf(said);
  const traps = clauses.filter((c) => trapIn(c));
  if (traps.length !== 1 || !bareTrap(traps[0])) return false;
  const others = clauses.filter((c) => c !== traps[0]);
  if (!others.every((c) => FILLER.test(c) || plainEvent(c))) return false;
  return earlier
    .flatMap(clausesOf)
    .every((c) => !FIRST_PERSON.test(c) || plainEvent(c) || FILLER.test(c) || bareTrap(c));
}

/** Raw or unclear: piling on now, or distress, a concern word or hard news lately. Quiet then. */
function raw(said: string, recent: readonly string[]): boolean {
  return pilingOn(said) || recent.some((t) => DISTRESS.test(t) || concerned(t) || hardNews(t));
}

/**
 * The note for this reply, or ''. `callerTurns` are the caller's turns on
 * this call, oldest first, ending with the one this reply answers.
 */
export function calibratedChallengeNote(
  said: string,
  callerTurns: readonly string[],
  opts: { crisis: boolean; held?: boolean },
  env: Env = process.env
): string {
  // held: crisis risk noted on this call (exits-held.ts), quiet for the rest of it. Unset is held.
  if (opts.crisis || opts.held !== false || !said || !calibratedChallengeOn(env)) return '';
  const kind = trapIn(said);
  if (!kind || JOKING.test(said)) return '';
  const recent = callerTurns.slice(-RAW_LOOKBACK);
  if (raw(said, recent) || !wholeCalmThought(said, recent.slice(0, -1))) {
    log.info({ behaviour: 'calibrated_challenge', kind, skipped: 'raw' }, 'Challenge held back');
    return '';
  }
  if (callerTurns.slice(0, -1).some((t) => trapIn(t) === kind)) return '';
  log.info(
    { behaviour: 'calibrated_challenge', kind },
    'Challenge note added to the turn reminder'
  );
  return NOTES[kind];
}

/** CALLER_SETS_DEPTH's note when it has one (they closed the topic), else the challenge note. */
export function depthOrChallengeNote(
  said: string,
  callerTurns: readonly string[],
  opts: { crisis: boolean; held?: boolean },
  env: Env = process.env
): string {
  return (
    callerSetsDepthNote(said, callerTurns, opts, env) ||
    calibratedChallengeNote(said, callerTurns, opts, env)
  );
}
