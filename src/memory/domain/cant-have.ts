/**
 * What the caller, or someone in their life, can't have: allergies, intolerances and food rules.
 *
 * These can't be left to recall. Asked "is there anything I can't eat?", recall ranked "making
 * soup tonight" above a stored allergy (dev, 2026-12-24), and a miss here does harm. So the
 * caller card (agents/multi-agent/caller-card) states them from the start of the call.
 *
 * Extractors word these freely ("allergies = cashews", "health = allergic to cashews", "diet =
 * vegetarian"), so a fact counts by its key or its value. A fact that says there is none ("no
 * known allergies", "no longer vegan") does not count. When unsure it counts: an extra line is
 * cheap, a missing one is not.
 *
 * @module memory/domain/cant-have
 */
interface StatedFact {
  readonly entity: string;
  readonly key: string;
  readonly value: string;
}

const CONDITION =
  'allerg(?:y|ies|ic)|intoleran(?:t|ces?)|anaphyla(?:xis|ctic)|epi-?pen|co?eliac(?: disease)?';
const FOOD_RULE =
  'vegan|vegetarian|pescatarian|halal|kosher|(?:gluten|dairy|lactose|nut|egg|sugar|alcohol)[- ]free';

/** Keys whose value names the thing itself: "allergy = cashews", "diet = vegan". */
const KEY = new RegExp(
  `\\b(?:${CONDITION}|diet|dietary|food (?:restrictions?|rules?|limits?))\\b`,
  'i'
);
const VALUE = new RegExp(
  `\\b(?:${CONDITION})\\b|\\b(?:can'?t|can ?not|must ?n[o']t|not allowed to|unable to) (?:eat|drink|have any)\\b`,
  'i'
);
/** A food rule counts as someone's own only when it is all the value says: not "a vegan bakery". */
const OWN_RULE = new RegExp(
  `^(?:(?:is|am|i'm|a|an|strict(?:ly)?|mostly|eats?|keeps?|only) )*(?:${FOOD_RULE})(?: diet)?\\.?$`,
  'i'
);
/** A key about talk or tastes, not a limit: "asked about allergies", "diet book". */
const NOT_A_LIMIT = /\b(?:ask(?:ed|s|ing)?|question|curious|interest(?:ed)?|topic|book|season)\b/i;
const NONE = new RegExp(
  `^(?:no|none|nothing|n/?a|unknown|not (?:any ?more|sure|known))\\b(?! (?:${FOOD_RULE}|nuts?|dairy|gluten|meat|eggs?|fish|shellfish|pork|alcohol|sugar))` +
    `|\\b(?:no|not|never|isn'?t|aren'?t|without|used to be|outgr[eo]wn?)(?! only| just)(?: [\\w'-]+){0,2} (?:${CONDITION}|${FOOD_RULE})\\b`,
  'i'
);

const SELF = /^(?:user|caller|speaker|me|self)$/i;
/** Lines that differ only in case, spacing or punctuation are one line. */
const same = (line: string): string =>
  line
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

const tidy = (s: string): string => s.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();

/** One line for a fact that says what someone can't have, or null: "allergic to cashews". */
export function cantHaveLine(fact: StatedFact): string | null {
  const [entity, key, value] = [fact.entity, fact.key, fact.value].map(tidy);
  if (!entity || !value || NOT_A_LIMIT.test(key) || NONE.test(value)) return null;
  const byKey = KEY.test(key);
  if (!byKey && !VALUE.test(value) && !OWN_RULE.test(value)) return null;
  // The value alone, unless it needs its key to make sense ("allergies: cashews").
  const what = byKey && !VALUE.test(value) && !OWN_RULE.test(value) ? `${key}: ${value}` : value;
  return SELF.test(entity) ? what : `${entity}: ${what}`;
}

/** Each distinct line, the caller's own first, in the order given within each. */
export function cantHaveLines(facts: readonly StatedFact[]): string[] {
  const own: string[] = [];
  const others: string[] = [];
  const seen = new Set<string>();
  for (const fact of facts) {
    const line = cantHaveLine(fact);
    if (!line || seen.has(same(line))) continue;
    seen.add(same(line));
    (SELF.test(tidy(fact.entity)) ? own : others).push(line);
  }
  return [...own, ...others];
}
