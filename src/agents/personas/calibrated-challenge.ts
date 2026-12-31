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
 * The note waits one turn. A turn's crisis read is still in flight while its reply is built, so
 * the note goes on the reply after the trap, and only once the trap turn and the caller's turns
 * before it have each finished a crisis read of none or low (turnReadLow, services/safety). Any
 * doubt is quiet: a read in flight, failed, timed out or higher, or no read at all. The reply it
 * rides must be one the crisis gate is holding for this turn's read, and this turn must say
 * nothing about the caller (no I, me or my), since a timed-out read releases a held reply
 * unread. Quiet then, the trap kind stays unused and can fire later. On top of
 * that it backs off when they are raw: never on a crisis-guided reply or any later turn of a
 * call with crisis risk noted (held, exits-held.ts), never with distress, any hopeless,
 * self-worth, sad, lonely, exhausted or overwhelmed words (the shared concern patterns), two
 * traps at once, hard news (illness, loss, a breakup) or a joke at their own expense ("I'm such
 * an idiot lol") in the trap turn, this one or the ones before. Each kind of trap gets the note
 * only the first time it shows up on a call, so Ferni doesn't keep pressing. The note itself
 * tells the model to let it go if they have moved on or sound worse.
 *
 * Precedence (depthOrChallengeNote): CALLER_SETS_DEPTH wins. A caller who
 * just closed a topic gets taken at their word, not challenged.
 *
 * @module agents/personas/calibrated-challenge
 */

import type { llm } from '@livekit/agents';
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
import { turnReadLow } from '../../services/safety/index.js';
import { createLogger } from '../../utils/safe-logger.js';
import { callerSetsDepthNote } from './caller-sets-depth.js';
import { callerTurnsOf } from './happy-exits.js';
import { callerTurns } from './turn-attunement.js';
import { hardNews } from './turn-candor.js';

const log = createLogger({ module: 'CalibratedChallenge' });

type ChallengeKind =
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

/** Caller turns before this one that must all read calm, the trap turn last. */
const RAW_LOOKBACK = 3;

/**
 * crisis: a crisis-guided reply. held: risk noted on the call. sessionId: whose crisis reads.
 * gated: the crisis gate holds this reply for this turn's read (turn-request's options.held).
 */
type TurnOpts = { crisis: boolean; held?: boolean; sessionId?: string; gated?: boolean };

const CBT_NOTE =
  "If what they say now is still on it and calm, test that thought once, gently: name one thing you know that doesn't fit it, or ask what they'd say to a friend who said it about themselves. " +
  'The shape, never the words. One line, curious not correcting, no lecture. If they moved on or sound worse, let it go; if they push back or it lands wrong, drop it and stay with them.';

const NOTES: Record<ChallengeKind, string> = {
  catastrophizing: `Their last turn made one setback into everything ruined. ${CBT_NOTE}`,
  'always-or-never': `Their last turn described themselves in always-or-never terms. ${CBT_NOTE}`,
  'mind-reading': `Their last turn said they know what everyone thinks of them. ${CBT_NOTE}`,
  'fortune-telling': `Their last turn called a bad outcome certain before it happened. ${CBT_NOTE}`,
  'name-calling': `Their last turn called themselves a name. Don't agree and don't just soothe it. ${CBT_NOTE}`,
  'fixed-story':
    "Their last turn told a fixed story about who they are. Don't argue with it. " +
    'If they are still on it and calm, ask once about a time it was not true, a moment they did the thing they say they cannot, the shape never the words, and let them tell it.',
};

/** The first thinking trap in a turn, or undefined. */
const trapIn = (said: string): ChallengeKind | undefined =>
  TRAPS.find(([, re]) => re.test(said))?.[0];

/** Raw or unclear: piling on, a joke, distress, a concern word or hard news. Quiet then. */
const raw = (turns: readonly string[]): boolean =>
  turns.some(
    (t) => pilingOn(t) || JOKING.test(t) || DISTRESS.test(t) || concerned(t) || hardNews(t)
  );

/** Anything the caller says about themselves now: whole words, curly apostrophes too. */
const FIRST_PERSON = /\b(?:i|i['\u2019](?:m|ve|d|ll)|me|my|myself|mine)\b/i;

/**
 * The reply after `turns[at - 1]`'s trap could carry the note: this turn says nothing about the
 * caller (an acknowledgement, a question back) and nobody is raw in it or the turns before.
 */
function rides(turns: readonly string[], at: number): boolean {
  const kind = at > 0 ? trapIn(turns[at - 1]) : undefined;
  if (!kind || FIRST_PERSON.test(turns[at])) return false;
  return !raw(turns.slice(Math.max(0, at - RAW_LOOKBACK), at + 1));
}

/**
 * The note for this reply, or ''. `callerTurns` are the caller's turns on this call, oldest
 * first, the last one being `said` (or holding it), the one this reply answers. The trap is in
 * the turn before: this turn's crisis read is always still in flight when the reply is built,
 * so the note waits one turn. It rides only a reply the crisis gate is holding for this turn's
 * read (`gated`), and only when this turn says nothing about the caller, because a read that
 * times out releases the held reply unread. The trap turn and the ones before it must each
 * have finished a calm crisis read.
 */
function calibratedChallengeNote(
  said: string,
  callerTurns: readonly string[],
  opts: TurnOpts,
  env: Env
): string {
  // held: crisis risk noted on this call (exits-held.ts), quiet for the rest of it. Unset is held.
  if (opts.crisis || opts.held !== false || !opts.gated || !opts.sessionId || !said) return '';
  if (!flagOn('CALIBRATED_CHALLENGE', env) || callerTurns.length < 2) return '';
  const at = callerTurns.length - 1;
  const kind = trapIn(callerTurns[at - 1]);
  if (!kind) return '';
  const sessionId = opts.sessionId;
  const read = callerTurns
    .slice(Math.max(0, at - RAW_LOOKBACK), at)
    .every((t) => turnReadLow(sessionId, t));
  if (!read || FIRST_PERSON.test(said) || !rides(callerTurns, at)) {
    const skipped = read ? 'raw' : 'crisis-read';
    log.info({ behaviour: 'calibrated_challenge', kind, skipped }, 'Challenge held back');
    return '';
  }
  // Once per kind: an earlier trap of this kind that could have carried the note used it up.
  const used = callerTurns
    .slice(0, at)
    .some((_, i) => i > 0 && trapIn(callerTurns[i - 1]) === kind && rides(callerTurns, i));
  if (used) return '';
  log.info(
    { behaviour: 'calibrated_challenge', kind },
    'Challenge note added to the turn reminder'
  );
  return NOTES[kind];
}

/**
 * CALLER_SETS_DEPTH's note when it has one (they closed the topic), else the challenge note. The
 * challenge reads the caller's turns as the crisis reader keys them: every caller message
 * between two of Ferni's replies, joined (turn-attunement.ts callerTurns).
 */
export function depthOrChallengeNote(
  said: string,
  chatCtx: llm.ChatContext,
  opts: TurnOpts,
  env: Env = process.env
): string {
  return (
    callerSetsDepthNote(said, callerTurnsOf(chatCtx), opts, env) ||
    calibratedChallengeNote(said, callerTurns(chatCtx.items), opts, env)
  );
}
