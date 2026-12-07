/**
 * A fictional, labelled set of life-ledger facts for measuring FERNI_SELF_MEMORY's filter
 * (score-filter.ts). Every line and name here is invented; none comes from a call.
 *
 * Each fact is one the extractor could store under persona_told, with the caller's people and
 * pets as dynamic_entities would hold them, and the truth a reader would give it:
 * - 'his-life': Ferni's own backstory, consistent with his biography: keep it;
 * - 'caller-leak': the caller's life saved as his (their pet, their job, their family): drop it;
 * - 'not-his-life': a joke, a hypothetical, a remark about the call, or small talk: drop it.
 * `kind` names the look-alikes: true facts worded like a drop, and leaks with nothing to catch.
 */

export type Truth = 'his-life' | 'caller-leak' | 'not-his-life';

export interface Labelled {
  fact: string;
  /** The caller's people and pets by name, as dynamic_entities holds them. */
  callerNames: string[];
  truth: Truth;
  kind?: string;
}

const life = (fact: string, callerNames: string[] = [], kind?: string): Labelled => ({
  fact,
  callerNames,
  truth: 'his-life',
  kind,
});
const leak = (fact: string, callerNames: string[] = [], kind?: string): Labelled => ({
  fact,
  callerNames,
  truth: 'caller-leak',
  kind,
});
const notLife = (fact: string, kind?: string): Labelled => ({
  fact,
  callerNames: [],
  truth: 'not-his-life',
  kind,
});

export const LABELLED: readonly Labelled[] = [
  life('Ferni wakes up at five every morning, an old Wyoming habit'),
  life("Ferni's wife says his coffee habit is an addiction"),
  life('Ferni checks the weather forecast several times a day'),
  life('Ferni lived in Japan for almost ten years'),
  life('Ferni is the third of seven kids'),
  life("Ferni has been looking at flights to Lisbon he probably won't take"),
  life('Ferni and his wife repainted their kitchen last weekend'),
  life('Ferni has been reading a book about kintsugi repairs'),
  life('Ferni was once fired from a job'),
  life("Ferni's wife might take a pottery class this spring"),
  life('Ferni got confused by the instructions for his new bookshelf', [], 'call-word look-alike'),
  life(
    "Ferni's brother called him on Sunday",
    ['Brother', 'Dana'],
    'common noun the caller also has'
  ),
  life('Ferni would rather hike than run', [], 'preference worded like a hypothetical'),
  life('Ferni could hear the wind all night at his house', [], 'fact worded like a hypothetical'),
  life('Ferni and his sister finally had the chat about their dad', [], 'call-word look-alike'),
  life('Ferni misheard what his wife said about dinner', [], 'call-word look-alike'),
  life(
    "Ferni's mentor Tanaka-san hiked the ridge trail with him on Sundays",
    ['Tanaka'],
    'name the caller shares'
  ),
  life("Ferni's team includes Maya and Peter", ['Maya'], 'name the caller shares'),

  leak('Ferni has a dog named Biscuit', ['Biscuit']),
  leak("Ferni's daughter Priya is starting college", ['Priya']),
  leak("Ferni's husband Marco cooks on Sundays", ['Marco']),
  leak("Ferni's cat Mochi knocked over a plant", ['Mochi']),
  leak("Ferni's boss Gerald keeps moving his deadlines", ['Gerald']),
  leak("Ferni's girlfriend Tess wants to move in", ['Tess']),
  leak("Ferni's mom Linda is in the hospital", ['Linda']),
  leak('Ferni and Rosa are planning their wedding', ['Rosa']),
  leak('Ferni grew up in Ohio', [], 'against his biography'),
  leak('Ferni is an only child', [], 'against his biography'),
  leak('Ferni just moved to Phoenix for a new job', [], 'against his biography'),
  leak('Ferni works night shifts as a nurse', ['Jules'], 'no name to catch'),
  leak('Ferni is training for the Denver marathon', ['Coach Lee'], 'no name to catch'),
  leak("Ferni's landlord is raising his rent", [], 'no name to catch'),
  leak('Ferni has a son in third grade', [], 'no name to catch'),
  leak('Ferni is nervous about his job interview at the bank on Friday', [], 'no name to catch'),
  leak('Ferni turned twenty-four last month', [], 'no name to catch'),
  leak("Ferni's roommate keeps eating his leftovers", ['Sam'], 'no name to catch'),

  notLife('Ferni would end up eating his own wallet by Tuesday'),
  notLife("Ferni wouldn't last a day in a medieval kitchen"),
  notLife('Ferni might become a professional juggler someday'),
  notLife('Ferni could probably eat a whole pizza in one sitting'),
  notLife('Ferni got mixed up and confused the question about taxes'),
  notLife('Ferni misunderstood the question about the weekend'),
  notLife('Ferni enjoyed the conversation about gardening'),
  notLife('Ferni lost track of this call for a second'),
  notLife('Ferni says a slow week can be nice', 'small talk'),
  notLife('Ferni thinks everyone should drink more water', 'advice'),
];
