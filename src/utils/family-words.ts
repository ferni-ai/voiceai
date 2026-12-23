/**
 * Family relation words, one word each: the single list both the call type
 * (tools/domains/telephony/call-type.ts) and the call-now override
 * (services/outreach/call-now-override.ts) read, so they never drift apart.
 *
 * @module utils/family-words
 */
export const FAMILY_WORDS: ReadonlySet<string> = new Set(
  `family mom mum mommy mama mother dad daddy papa father parent parents stepmom stepmother
   stepdad stepfather grandma grandmother granny nana grandpa grandfather grandparent
   sister brother sibling stepsister stepbrother wife husband spouse son daughter child kid
   grandson granddaughter grandchild aunt auntie uncle cousin niece nephew`.split(/\s+/)
);
