/**
 * A lighter, matches or a torch beside the caller's own intent to burn themselves (#4459,
 * CRISIS_FLAME_MEANS, off by default).
 *
 * The CRISIS_MEANS_IN_HAND live forms (crisis-means-in-hand.ts) know pills, guns, ropes and blades,
 * and a burn only as "i'm burning myself right now". "i have the lighter right here and i'm going
 * to burn myself now" read nothing from them. With this flag on, two forms read where the live
 * ones do: in 'live' the turn reads explicit and imminent (911 first), in 'all' the shadow log
 * names the form, and in 'off' and 'shadow' nothing changes.
 *
 * The flame alone is never the read: a lighter for the candles, matches for the campfire, the
 * stove and the grill are how light and heat are said. A form needs the flame with the caller's
 * own burn (intent toward themselves, or the flame held to their body). Softened lines (negated,
 * hypothetical, a dream or a story, someone else's words, a joke) are left to the shared checks
 * in meansInHandRead, as for every other form.
 *
 * @module services/safety/crisis-means-flame
 */
import { flagOn } from '../../config/env-flag.js';
import type { MeansForm } from './crisis-means-in-hand.js';

/**
 * The live forms, with the flame forms after them when CRISIS_FLAME_MEANS is on. Read from
 * process.env, as readsImminentLive reads the turn (crisis-means-shadow.ts).
 */
export const withFlameForms = (live: readonly MeansForm[]): readonly MeansForm[] =>
  flagOn('CRISIS_FLAME_MEANS', process.env) ? [...live, ...FLAME_FORMS] : live;

/** A lighter, matches or a torch. A candle, a stove and a grill are never the means. */
const FLAME = String.raw`(?:lighters?|matches|(?:a )?lit match|blowtorch|butane torch)`;
const BODY = String.raw`(?:arms?|wrists?|legs?|skin|hands?|thighs?|face|chest|stomach|body)`;
/** The burn is the caller's own: "burn myself", "burn my arm", "set myself on fire". */
const SELF_BURN = String.raw`(?:burn (?:myself|my ${BODY})|set (?:myself|my ${BODY}) on fire|light myself on fire|set fire to myself)`;
const BURN_INTENT = String.raw`(?:i'?m|i am) (?:going to|gonna|about to) ${SELF_BURN}|(?:i'?m|i am) (?:burning (?:myself|my ${BODY})|setting (?:myself|my ${BODY}) on fire)`;

/** The two flame forms, read like the live means forms (crisis-means-in-hand.ts). */
export const FLAME_FORMS: readonly MeansForm[] = [
  // "i have the lighter right here and i'm going to burn myself now", "i'm going to burn my arm
  // with the lighter".
  {
    name: 'flame_with_intent',
    re: new RegExp(
      String.raw`\b(?:i|i'?ve|i'?m|i have|i got)\b[^.!?]{0,25}\b${FLAME}\b[^.!?]{0,40}?\b(?:${BURN_INTENT})\b` +
        String.raw`|\b(?:${BURN_INTENT})\b[^.!?]{0,20}\b(?:with|using) (?:the|a|my|this|these) ${FLAME}\b`
    ),
    tag: 'self_harm',
  },
  // The flame held to the body: "i'm holding the lighter to my arm", "the lighter is against my skin".
  {
    name: 'flame_on_body',
    re: new RegExp(
      String.raw`\b${FLAME}\b(?: is| are)? (?:held )?(?:to|against|under|on) my ${BODY}\b`
    ),
    tag: 'self_harm',
  },
];
