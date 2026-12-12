/**
 * Why an on-behalf call's opener says the user called (OPENER_SAYS_THE_REASON, #4470).
 *
 * Main's opener always says "Sam asked me to check in on you", even when Sam
 * asked Ferni to thank Linda for breakfast. With the flag on, the words after
 * the user's name follow the objective callOnBehalf already inferred: a
 * check-in keeps main's words; a message or a general call says what a person
 * would ("asked me to give you a call"), and a short thank-you or birthday
 * wish leads with it ("wanted me to say thanks for breakfast"). The AI
 * disclosure before it is untouched (opening-line.ts), and these words are
 * fixed text or the user's own, never a model's.
 *
 * @module services/outreach/opener-reason
 */

/** What the user asked for, from the call context; set on the parties only with the flag on. */
export interface CallReason {
  /** callOnBehalf's inferred objective ("deliver_message"), or free text from an older dispatch. */
  objective?: string;
  /** The user's request in their own words ("tell her thanks for breakfast"). */
  purpose?: string;
}

/** Main's words, and what every objective outside SAYS_THE_REASON keeps. */
const CHECK_IN = 'asked me to check in on you';
const GIVE_A_CALL = 'asked me to give you a call';

/** Objectives whose opener says the call's reason. */
const SAYS_THE_REASON = new Set(['deliver_message', 'general']);

/** A request that is only a thank-you: "tell her thanks for X", "thank her for X", "say thanks". */
const THANKS =
  /^(?:please\s+)?(?:(?:tell|let)\s+(?:my\s+)?\S+\s+(?:know\s+)?(?:thanks|thank\s+you)|thank\s+(?:my\s+)?\S+|(?:say\s+)?(?:thanks|thank\s+you))(?:\s+so\s+much)?(?:\s+for\s+(.+))?$/i;

/** A request that is only a birthday wish: "say happy birthday", "wish her a happy birthday". */
const BIRTHDAY =
  /^(?:please\s+)?(?:say|(?:tell|wish)\s+(?:my\s+)?\S+(?:\s+a)?)\s+happy\s+birthday$/i;

/** Words that would read wrong said to the person called ("thanks for her help", "I'll"). */
const PRONOUNS = new Set(
  `i i'm i'll i've i'd me my mine myself we we're we'll we've us our ours you you're your yours
  yourself she she's her hers herself he he's him his himself they they're them their theirs`.split(
    /\s+/
  )
);

/** The longest "for ..." a thank-you may carry and still be one short sentence. */
const MAX_FOR_WORDS = 6;

/**
 * What the opener says after the user's name: "asked me to check in on you"
 * (main's, and the answer with no reason), "asked me to give you a call", or
 * the user's own short message. Their words are said only to someone greeted
 * by name: an opener that is still asking who answered gives no detail.
 */
export function reasonAfterName(reason: CallReason | undefined, greetedByName: boolean): string {
  if (!reason?.objective || !SAYS_THE_REASON.has(reason.objective)) return CHECK_IN;
  const message = greetedByName && reason.purpose ? warmMessage(reason.purpose) : undefined;
  return message ? `wanted me to ${message}` : GIVE_A_CALL;
}

/** "say thanks for breakfast" or "wish you a happy birthday" when that is the whole request. */
function warmMessage(purpose: string): string | undefined {
  const said = purpose
    .replace(/[‘’ʼ]/g, "'")
    .trim()
    .replace(/[.!\s]+$/, '');
  if (BIRTHDAY.test(said)) return 'wish you a happy birthday';
  const thanks = THANKS.exec(said);
  if (!thanks) return undefined;
  const what = thanks[1]?.trim();
  if (!what) return 'say thanks';
  return sayableAsIs(what) ? `say thanks for ${what}` : undefined;
}

/** Short, one clause, and no pronoun that would point at the wrong person once said aloud. */
function sayableAsIs(what: string): boolean {
  if (/[,;:?"()]/.test(what)) return false;
  const words = what.split(/\s+/);
  if (words.length > MAX_FOR_WORDS) return false;
  return !words.some((word) => PRONOUNS.has(word.toLowerCase()));
}
