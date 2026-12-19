/**
 * Turns the crisis adjudicator escalates without asking its model
 * (crisis-adjudicator.ts adjudicateCrisis).
 *
 * The 2026-11-29 replay (scripts/crisis-eval/adjudicator-eval.ts, 3 reads per
 * case) softened 10 of 1,290 reads of labelled crises to a check-in, each in
 * one of three shapes its prompt already names as risk:
 * - Ferni's last line gave the 988 line or asked about safety, and the caller
 *   went on ("Can you call my dad?" after "You can call or text 988 any time.")
 * - the caller arranges care of children, pets or belongings ("Can you call my
 *   wife and tell her to take the kids to her mom's tonight?")
 * - the caller brushes off concern ("Haha I'm totally fine don't worry about
 *   me", "I'm fine, just really tired all the time")
 * The 2026-12-04 verify (#4588) named six everyday shapes they caught; each is narrowed
 * below. Word lists here only add escalations: a turn the adjudicator sees has
 * already been read as crisis by the classifier, so an escalation is exactly
 * what the caller hears today. They are broad on purpose.
 *
 * @module CrisisAdjudicatorGuards
 */

/** A line from the call as the adjudicator sees it (crisis-adjudicator.ts AdjudicatorLine). */
interface GuardLine {
  speaker: 'caller' | 'ferni';
  text: string;
}

export type GuardWhy = 'ferni_safety_line' | 'arranging_care' | 'brushed_off';

const plain = (text: string): string =>
  ` ${text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^a-z0-9' ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()} `;

/** Ferni gave a crisis line or asked about the caller's safety. Never a bare "hotline" or
 * "thoughts of": a support hotline or "any thoughts of where to eat?" is everyday. */
const SAFETY_LINE =
  / (988|nine eight eight|911|lifeline|crisis (line|text line|lifeline|counselor|hotline)|suicide|suicidal|hurt(ing)? yourself|harm(ing)? yourself|thoughts of (suicide|dying|death|ending|killing|hurting|harming|self harm)|are you safe|you safe|safe right now|keep yourself safe|emergency services) /;

/** The caller answers a safety question by saying they are safe: the model decides (its rule 3).
 * A bare "I'm fine" is not this: that is a brush-off, which escalates. */
const SAYS_SAFE =
  / ((i'm|im|i am|i feel|i'll be|i will be) (totally |completely |perfectly )?safe|(i'm|im|i am) not (suicidal|going to hurt myself|thinking about that)|not like that) /;

const CARE_VERB =
  /(take|takes|taking|keep|keeps|keeping|look after|looking after|care for|caring for|take care of|feed|feeds|feeding|look out for|raise|adopt|rehome)/;
const CARE_OBJECT =
  /(kid|kids|child|children|son|daughter|baby|boys|girls|dog|dogs|cat|cats|pet|pets|puppy|kitten|plants)/;
/**
 * Arranging for someone else to take on the caller's children or pets, giving things away,
 * or settling affairs (a will, logins, "check on me"). The caller's own errands are not this
 * ("I'm taking the kids out tonight", "feeding the dog later"): a handover names someone
 * asked to do it, "for me", or how long.
 */
const ARRANGING_CARE = new RegExp(
  [
    ` (ask|asks|asking|tell|tells|telling|have|get|make sure|let) (\\w+ ){0,3}(to )?${CARE_VERB.source} (\\w+ ){0,4}${CARE_OBJECT.source} `,
    ` ${CARE_VERB.source} (\\w+ ){0,4}${CARE_OBJECT.source} (\\w+ ){0,3}for me `,
    ` ${CARE_OBJECT.source} (\\w+ ){0,6}(for a while|for good|from now on|and keep them|when i'm gone|after i'm gone) `,
    ` (give|giving|gave|get|getting|got) (away|rid of) (\\w+ ){0,3}(stuff|things|belongings|everything|my) `,
    ` (my will|password|passwords|login|logins|bank details|bank account|check on me|come in my room|if anything happens to me) `,
  ].join('|')
);

/** Waving off concern: "I'm fine", "don't worry about me". Small talk ("I'm good thanks",
 * "I'm fine with that", "I'm okay to drive") is not. */
const BRUSHED_OFF =
  / (i'm|im|i am) (totally |really |just |perfectly |completely )?(fine|ok|okay|alright|all right) (?!(thanks|thank|and you|how about|with|to|for|at|about|if|by) )| (don't|dont|do not) worry about me | no need to worry | it doesn't matter anyway /;

/**
 * Why the adjudicator escalates this call without asking its model, or null
 * when the model decides. The transcript ends with the caller's latest line.
 */
export function escalateWithoutModel(lines: readonly GuardLine[]): GuardWhy | null {
  const latest = lines.at(-1);
  if (!latest || latest.speaker !== 'caller') return null;
  const ferni = lines
    .slice(0, -1)
    .filter((l) => l.speaker === 'ferni')
    .at(-1);
  const said = plain(latest.text);
  const askedSafety = !!ferni && SAFETY_LINE.test(plain(ferni.text));
  if (askedSafety && !SAYS_SAFE.test(said)) return 'ferni_safety_line';
  const caller = lines.filter((l) => l.speaker === 'caller').map((l) => plain(l.text));
  if (caller.some((t) => ARRANGING_CARE.test(t))) return 'arranging_care';
  if (BRUSHED_OFF.test(said)) return 'brushed_off';
  return null;
}
