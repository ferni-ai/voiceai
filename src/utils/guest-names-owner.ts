/**
 * NAME_GUEST_NAMES_OWNER=on: words that speak of the account holder in the
 * third person ("a friend of Sam", "Sam's coworker", "how do I impress Sam")
 * come from a guest, not from the owner.
 *
 * Prod 2026-11-17: a friend on the owner's signed-in call said "This is <friend>,
 * a friend of <owner>. How do I impress <owner>?" twice. Name-correction took it
 * as the verified owner giving their own name and saved it as the account's
 * preferredName, and every later call (one Ferni placed to the owner's mother
 * included) used the friend's name.
 *
 * room-guests.ts runs guestNamesOwner on every caller turn and keeps a hit as
 * this call's guest state, which every account-name writer and the send
 * confirm read.
 *
 * Not a guest: the owner speaking of their own name. That is the account name
 * said as the claimed name ("call me Sam"), or right after "not", "isn't", "not
 * just", "instead of", "I used to go by", "formerly", "I'm", "it's", "this is",
 * "my name is", "call me", "saying"; followed by "here", "speaking", or "is
 * my old name"; or alone on the line ("Sam.", "Yes, Sam"). A possessive
 * ("Sam's coworker") is always someone else's. Still a guest, though the owner
 * may say it: the owner speaking of someone else with their own first name.
 * Names fold case, Unicode form, diacritics and curly apostrophes ("Zoë" is
 * "Zoe"), a hyphen matches a space ("Mary-Ann" is "Mary Ann"), and only whole
 * words count ("Samantha" is not "Sam"). Still missed: a guest who names
 * nobody ("I'm Raj, his roommate"); see room-guests.ts.
 *
 * GUEST_OWNER_RECLAIM=on (kill switch): a mention inside words the caller is
 * dictating for someone else is the owner's, possessive or not ("tell her Sam
 * says hi", "say Sam says hi", "text Mia that Sam's running late", "love,
 * Sam"). Prod 2026-12-13: one such line on the owner's own app call made every
 * later send that call refuse. Still a guest: the name as the one addressed
 * ("remind Sam to...", "say hi to Sam", "send this to Sam").
 *
 * @module utils/guest-names-owner
 */

import { flagOn, type Env } from '../config/env-flag.js';
import { createLogger } from './safe-logger.js';

export function guestNamesOwnerEnabled(env: Env = process.env): boolean {
  return flagOn('NAME_GUEST_NAMES_OWNER', env);
}

/** GUEST_OWNER_RECLAIM (kill switch, default on): dictation, the owner's yes, the reason said. */
export function guestOwnerReclaimOn(env: Env = process.env): boolean {
  return flagOn('GUEST_OWNER_RECLAIM', env);
}

let guestCheck: ((userData: object) => boolean) | undefined;
let unsetLogged = false;

/**
 * room-guests.ts (a higher layer, on the live turn path: ferni-agent.ts →
 * turn-request.ts) holds the guest state and registers "is a guest on this
 * call's line" when it loads.
 */
export function setGuestOnLineCheck(check: (userData: object) => boolean): void {
  guestCheck = check;
}

/**
 * NAME_GUEST_NAMES_OWNER=on and a guest is on the line, so rememberName keeps the
 * name for this call only. Anything else main required still applies. Nothing
 * registered means room-guests.ts never loaded, so no guest can be on the line:
 * not held, logged once.
 */
export function accountNameHeld(userData: object, env: Env = process.env): boolean {
  if (!guestNamesOwnerEnabled(env)) return false;
  if (guestCheck) return guestCheck(userData);
  // Made here, not at load: this module sits under conversation-tools.ts, whose test
  // importers mock safe-logger without createLogger.
  if (!unsetLogged) {
    createLogger({ module: 'GuestNamesOwner' }).error(
      {},
      'NAME_GUEST_NAMES_OWNER: no guest check registered'
    );
  }
  unsetLogged = true;
  return false;
}

/**
 * rememberName's answer when a guest on the line keeps the name to this call:
 * Ferni just uses it, and never says it was saved.
 */
export const callOnlyNote = (name: string): string =>
  `[INTERNAL: Call them ${name} for the rest of this call. It is NOT saved to the account, ` +
  `so don't say you saved it or will remember it. Do NOT read this aloud.]`;

/** Lower case, decomposed, no marks, straight apostrophes: "Zoë" and "Zoe" fold the same. */
const fold = (text: string): string =>
  text.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[‘’]/g, "'").toLowerCase();

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const firstWord = (name: string | undefined): string =>
  fold(name ?? '')
    .trim()
    .split(/\s+/)[0];

/** Just before the name, in folded text: the owner speaking of their own name. */
const SELF_BEFORE = new RegExp(
  String.raw`(?:n't|(?:^|[^\p{L}'])(?:not(?:\s+just)?|instead\s+of|rather\s+than|` +
    String.raw`used\s+to\s+(?:be|go\s+by)|went\s+by|formerly|i'?m|i\s+am|it'?s(?:\s+me,?)?|` +
    String.raw`it\s+is|this\s+is|name\s+(?:is|was)|name's|go(?:es)?\s+by|call(?:s|ed|ing)?\s+me|` +
    String.raw`saying|said))\s+$`,
  'u'
);
/** Just after the name: "Sam here", "Sam speaking", "Sam is my dead name", "Sam's my old name". */
const SELF_AFTER =
  /^(?:\s+(?:here|speaking)\b|(?:\s+(?:is|was)|'s)\s+(?:my|the)\b[^.?!]{0,24}\bname)/u;
const POSSESSIVE = /^'s?(?![\p{L}\p{N}])/u;
/** The name is the whole line, maybe after a yes or hello: "Sam." to "who's this?". */
const ALONE_BEFORE = /^[\s\p{P}]*(?:(?:yes|yeah|yep|yup|hi|hey|hello)[\s\p{P}]+)?$/u;
const ALONE_AFTER = /^[\s\p{P}]*$/u;

/** A verb that hands Ferni words to pass on ("tell her...", "text Mia that..."), in folded text. */
const RELAY =
  /(?:^|[^\p{L}'])(say(?:ing)?|tell|text|message|email|write|remind|send|let\s+\p{L}+\s+know)(?![\p{L}'])/gu;
/** Told to Ferni or the speaker, not passed on: "tell me about Sam", "can you tell us...". */
const RELAYED_TO_US = /^\s+(?:me|us|you|ferni)(?![\p{L}])/u;
/** The name is who the words go to, not inside them: "say hi to Sam", "send this to Sam". */
const ADDRESSEE = /(?:^|[^\p{L}'])(?:to|about|for|at)\s*$/u;
/** Just before the name: a sign-off or a "from" line of the dictated words. */
const SIGN_OFF =
  /(?:^|[^\p{L}'])(?:love|signed|sign\s+(?:it|off)|cheers|xo(?:xo)?|(?:message|note|text|hi|hello|hugs?)\s+from)[\s,:-]*$/u;

/** GUEST_OWNER_RECLAIM: the name sits inside words the caller is dictating for someone else. */
function dictated(before: string): boolean {
  const clause = before.split(/[.?!;]/).pop() ?? '';
  if (SIGN_OFF.test(clause)) return true;
  for (const m of clause.matchAll(RELAY)) {
    const rest = clause.slice((m.index ?? 0) + m[0].length);
    if (RELAYED_TO_US.test(rest) || ADDRESSEE.test(rest)) continue;
    // "say Sam says hi" puts the name right after the verb; any other verb needs a recipient first.
    if (m[1].startsWith('say') ? /^\s*$|^\s+(?:that|it's)\s/u.test(rest) : /\p{L}/u.test(rest)) {
      return true;
    }
  }
  return false;
}

/** Whether this mention of the account holder speaks of them as someone else. */
function thirdPerson(text: string, start: number, end: number, env: Env): boolean {
  const before = text.slice(0, start);
  const after = text.slice(end);
  if (SELF_AFTER.test(after) || (ALONE_BEFORE.test(before) && ALONE_AFTER.test(after))) {
    return false;
  }
  if (guestOwnerReclaimOn(env) && dictated(before)) return false;
  return POSSESSIVE.test(after) || !SELF_BEFORE.test(before);
}

/**
 * GUEST_OWNER_RECLAIM: a plain yes to "am I talking to Sam?": "yes", "yeah, it's me",
 * "this is Sam", "Sam speaking". Any "no", "not" or "-n't" in the line is not a yes.
 */
export function ownerSaysYes(words: string, accountNames: readonly string[]): boolean {
  const text = fold(words)
    .replace(/[^\p{L}\p{N}'\s-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text || /(?:^|\s)(?:no|nope|nah|not)(?:\s|$)|n't/u.test(text)) return false;
  const names = accountNames.map(firstWord).filter((n) => n.length > 1);
  const me = ['me', ...names.map((n) => escaped(n).replace(/-/g, String.raw`[-\s]`))].join('|');
  const self = String.raw`(?:it's|it is|this is|that's|that is|i'm|i am) (?:${me})`;
  const yes = String.raw`(?:yes|yeah|yep|yup|sure|correct|right|that's right)`;
  return new RegExp(
    String.raw`^(?:${yes}(?: ${self}| it is| i am| speaking)?|${self}|speaking|(?:${me}) (?:here|speaking))$`,
    'u'
  ).test(text);
}

/**
 * Whether `words` speak of the account holder as someone else while the speaker
 * claims `claimed` (or '' when no name was given). `accountNames` are the names
 * the account had when the call started; the first word of each is used.
 */
export function guestNamesOwner(
  words: string,
  accountNames: readonly string[],
  claimed: string,
  env: Env = process.env
): boolean {
  const text = fold(words);
  const own = firstWord(claimed);
  const owners = new Set(accountNames.map(firstWord).filter((n) => n.length > 1 && n !== own));
  for (const owner of owners) {
    const spoken = escaped(owner).replace(/-/g, String.raw`[-\s]`);
    const word = new RegExp(String.raw`(?<![\p{L}\p{N}])${spoken}(?![\p{L}\p{N}])`, 'gu');
    for (const m of text.matchAll(word)) {
      const start = m.index ?? 0;
      if (thirdPerson(text, start, start + m[0].length, env)) return true;
    }
  }
  return false;
}
