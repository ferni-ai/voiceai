/**
 * Connection nudge (CONNECTION_NUDGE=on, off by default; bigger-lives move 1,
 * issue #6476): now and then, a returning caller's happy goodbye suggests one
 * small way to reach someone they mentioned warmly on the call ("maybe send
 * your sister that photo").
 *
 * In a 2026 randomized study of 296 students, only texting another person
 * lowered loneliness; a supportive chatbot did no better than journaling
 * (Li, Dunn et al., UBC). Ferni's goodbye can point the caller toward their
 * people instead of back to him.
 *
 * It fires only when all hold: the caller has had FRIEND_AFTER_CALLS calls or
 * more, this is one call in CALLS_PER_NUDGE (by call count, so at most about
 * weekly for a daily caller), the call was not heavy (happy-exits.ts decides),
 * and the caller named someone in their life ("my sister", "my friend") in a
 * sentence with nothing hard in it (person-valence.ts toneOf). The person is
 * named the caller's way, turned to "your". No question, no task, no follow-up
 * is kept: the next call doesn't check up on it.
 *
 * The suggestion comes before the goodbye and has no question, so the farewell
 * watcher (call-farewell.ts; ferniSaysGoodbye reads the reply's last 300
 * characters and refuses one ending on "?") ends the call as it would after a
 * plain goodbye.
 *
 * Read by happy-exits.ts, which owns the goodbye note.
 *
 * @module agents/personas/connection-nudge
 */
import { flagOn, type Env } from '../../config/env-flag.js';
import { toneOf } from '../../memory/index.js';

function connectionNudgeOn(env: Env = process.env): boolean {
  return flagOn('CONNECTION_NUDGE', env);
}

/** A caller he knows (as ferni-asks-help.ts): past "getting to know". */
const FRIEND_AFTER_CALLS = 5;
/** At most one call in this many. */
const CALLS_PER_NUDGE = 7;

const PEOPLE =
  'mom|mum|mother|dad|father|wife|husband|partner|sister|brother|son|daughter|grandma|grandpa|grandmother|grandfather|aunt|uncle|cousin|niece|nephew|girlfriend|boyfriend|fianc[eé]e?|best friend|friend|friends|roommate|neighbor|neighbour|kids';
/** "my sister", "my best friend", "my old roommate": whole words, one optional word between. */
const MY_PERSON = new RegExp(`\\bmy\\s+(?:(?!best\\b)[a-z']+\\s+)?(${PEOPLE})\\b`, 'i');

/**
 * The person to suggest, in the caller's words ("my sister"), from the latest
 * caller sentence that names one with nothing hard, uncertain or sad in it.
 */
function warmlyMentioned(callerTurns: readonly string[]): string | undefined {
  let found: string | undefined;
  for (const turn of callerTurns) {
    for (const sentence of turn.split(/[.!?]+/)) {
      const m = MY_PERSON.exec(sentence);
      const tone = m ? toneOf(sentence) : undefined;
      if (m && (tone === null || tone === 'good')) found = `my ${m[1].toLowerCase()}`;
    }
  }
  return found;
}

interface NudgeInput {
  callerTurns: readonly string[];
  /** Calls before this one (personal-beats.ts priorCallsOf); unknown never nudges. */
  priorCalls?: number;
}

/** True on the calls a nudge may ride: a known caller, one call in CALLS_PER_NUDGE. */
function nudgeCall(priorCalls: number | undefined): boolean {
  return (
    priorCalls !== undefined &&
    priorCalls >= FRIEND_AFTER_CALLS &&
    priorCalls % CALLS_PER_NUDGE === 0
  );
}

/** The goodbye line, or '' (flag off, not this call, or nobody named warmly). Heavy calls never reach here. */
export function connectionNudgeLine(input: NudgeInput, env: Env = process.env): string {
  if (!connectionNudgeOn(env) || !nudgeCall(input.priorCalls)) return '';
  const who = warmlyMentioned(input.callerTurns);
  if (!who) return '';
  const yours = who.replace(/^my\b/, 'your');
  return (
    `They mentioned ${yours} on this call. As you let them go, you may suggest, in a few warm words, one small way to reach ${yours} soon, like a quick text or call. ` +
    'Say it once, as an idea, not a task, before your goodbye, so the goodbye is the last thing you say: no question, and nothing about checking in on it later.'
  );
}
