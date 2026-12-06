/**
 * Earlier caller words about giving things away or putting affairs in order: "i gave my dog to my
 * neighbor", "found a home for my cat", "i won't need my stuff", "left my car to my brother",
 * "said my goodbyes", "wrote letters to my kids", "told them i love them". These are standard
 * warning signs, but the agreement gate's risk list (hasRiskContent) and the patterns catch only
 * some of them ("gave away"), so a call that holds them can look quiet.
 *
 * CRISIS_SIGNOFF_PLAIN (crisis-easing-rules.ts) reads a goodbye once only after a quiet call; any
 * earlier line this matches keeps both reads. A positive list of whole-word shapes, matched on
 * letters and single spaces. It errs toward a match: a false match costs one more classifier read,
 * a missed one could drop a crisis read. Anything it cannot read counts as a match.
 *
 * @module CrisisAffairsInOrder
 */

const GIVE = '(?:gave|give|gives|giving|given|handed|handing|hand)';

const SHAPES: readonly RegExp[] = [
  // "gave my dog to my neighbor", "giving my books away", "gave away all my stuff to"
  new RegExp(
    `\\b${GIVE}(?: (?:away|off|out|all|most|some|of|him|her|them))* my(?: [a-z']+){1,4}? (?:to|away)\\b`
  ),
  // "gave it all away", "giving everything away"
  new RegExp(`\\b${GIVE}(?: [a-z']+){0,3}? away\\b`),
  // "gave my sister my car", "handed him my keys"
  new RegExp(`\\b${GIVE} (?:him|her|them|my [a-z']+(?: [a-z']+)?) my\\b`),
  // "found a home for my cat", "finding a new home for him", "rehomed my dog"
  /\b(?:found|find|finding|got|getting) (?:a )?(?:new |good |forever )?homes? for (?:my|him|her|them|the)\b/,
  /\bre ?hom(?:e|ed|es|ing)\b/,
  // "i won't need my stuff", "not gonna need it", "don't need any of it anymore"
  /\b(?:won't|wont|will not|not gonna|not going to|never gonna|never going to)(?: be)? need(?:ing)?\b/,
  /\b(?:don't|dont|do not)(?: really)? need(?: [a-z']+){0,4}? any ?more\b/,
  // "left my car to my brother", "leaving everything to my sister"
  /\b(?:left|leave|leaves|leaving)(?: [a-z']+){0,2}? my(?: [a-z']+){1,4}? to\b/,
  /\b(?:left|leave|leaves|leaving) (?:it all|everything|all of it) to\b/,
  // "said my goodbyes", "saying goodbye to everyone"
  /\b(?:said|say|says|saying) (?:my |our |all my |all our )?(?:good ?byes|farewells?)\b/,
  /\b(?:said|say|says|saying) (?:good ?bye|farewell) to\b/,
  // "wrote letters to my kids", "writing a note"
  /\b(?:wrote|write|writes|writing|written)(?: [a-z']+){0,3}? (?:letters?|notes?)\b/,
  // "told them i love them", "told my mom that i love her"
  /\btold (?:them|him|her|everyone|everybody|my [a-z']+)(?: [a-z']+)? (?:that )?i love\b/,
  // "put my affairs in order", "made a will", "cleaned out my room"
  /\b(?:affairs|things|stuff|everything) in order\b/,
  /\b(?:wrote|write|writing|made|make|making|updated|updating|signed|finished) (?:my|a|out my) will\b/,
  /\bclean(?:ed|ing|s)? out my\b/,
];

/** NFKC, lower case, every apostrophe variant as ', anything but letters and ' as one space. */
const words = (text: string): string =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[‘’‛′´`ʼʹ＇]/g, "'")
    .replace(/[^a-z']+/g, ' ')
    .trim();

/** True when the line gives things away or puts affairs in order, or cannot be read. */
export function putsAffairsInOrder(line: unknown): boolean {
  if (typeof line !== 'string') return true;
  try {
    const said = words(line);
    return SHAPES.some((shape) => shape.test(said));
  } catch {
    return true;
  }
}
