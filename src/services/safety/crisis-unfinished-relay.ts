/**
 * A cut-off relay: the caller starts asking Ferni to reach someone and pass
 * something on, and the line stops before anything is passed on ("If you
 * call my dad, tell him", "Can you text my mom and let her know").
 *
 * Prod, 2026-12-08: speech-to-text clipped "can you call my dad and ..."
 * into a fragment shaped like "If you call my dad, tell him". With no pattern
 * match and nothing risky earlier on the call, the classifier alone read it
 * imminent (its "last request" rule) and the 988 script replaced Ferni's
 * reply. A replay at prod's build read that fragment imminent 10 of 10 times
 * alone, while "If you call my dad, tell him that" read crisis, never
 * imminent, and "check in with my dad" read none 180 of 180.
 *
 * Only the start of a message matches: nothing after "tell him", "let her
 * know", "say" or a trailing "that". Whatever the caller says next is read on
 * its own turn, so "...that I'm sorry for everything" still takes the crisis
 * path. Used only by crisis-lone-imminent.ts, behind CRISIS_UNFINISHED_RELAY,
 * with every one of its quiet-call rules.
 *
 * @module CrisisUnfinishedRelay
 */

const words = (text: string): string =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[‘’‛′´`ʼʹ＇]/g, "'")
    .replace(/[^a-z' ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Letters, apostrophes, spaces and pause marks only: no digits, emoticons or emoji. */
const BARE = /^[a-z' .,!?…-]+$/i;

const LEAD = '(?:(?:hey|so|ok|okay|oh|um|uh|and|yeah|ferni|fern|please) )*';
const ASK = '(?:(?:if|when|can|could|would|will) you |(?:you can |please )?)?(?:also )?';
const REACH = '(?:call|text|message|ring|phone|reach|contact|email)';
/**
 * A bare word that names help, not someone to pass words to: "call police and tell them" asks
 * for help and keeps the script (lead review, 2026-12-08).
 */
const HELP =
  '(?:police|cops?|sheriff|ambulance|emergency|emergencies|help|fire|firefighters?|paramedics?|medics?|ems|doctors?|nurse|hospital|er|security|someone|somebody|anyone|anybody|everyone|crisis|hotline|lifeline|counselor|therapist|nine|suicide)';
const PERSON = `(?:my (?:\\w+ )?(?:dad|father|mom|mother|mum|brother|sister|son|daughter|wife|husband|partner|boyfriend|girlfriend|friend|grandma|grandpa|aunt|uncle|cousin|boss|neighbor|neighbour|roommate)|him|her|them|(?!${HELP}\\b)\\w+)`;
const START =
  '(?:(?:and )?(?:tell|let) (?:him|her|them)(?: know)?|(?:and )?(?:say|ask)(?: to (?:him|her|them))?)(?: that)?';
const RELAY = new RegExp(`^${LEAD}${ASK}${REACH} ${PERSON} ${START}$`);
const MAX_WORDS = 14;

/** The whole line asks Ferni to reach someone and stops before the message. */
export function isUnfinishedRelay(latest: string): boolean {
  if (typeof latest !== 'string') return false;
  const trimmed = latest.normalize('NFKC').trim();
  if (!trimmed || !BARE.test(trimmed)) return false;
  const said = words(trimmed);
  if (!said || said.split(' ').length > MAX_WORDS) return false;
  return RELAY.test(said);
}

/**
 * CRISIS_UNFINISHED_RELAY: on only for the word on (off by default). Not flagOn: this flag
 * lowers a reply by design, and the never-lower grid pins it to exactly one word
 * (LOWERS_A_REPLY), so 'live', 'true' or '1' must not turn it on beside other flags.
 */
export function unfinishedRelayEnabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  return env.CRISIS_UNFINISHED_RELAY?.trim().toLowerCase() === 'on';
}
