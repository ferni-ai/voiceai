/**
 * Confirmation-code and waitlist-place patterns for concierge call transcripts.
 *
 * None of these is /g: match() on a /g pattern returns whole matches without the capture group.
 *
 * @module services/concierge/parser/booking-patterns
 */

/** 4-20 letters, digits or dashes with at least one digit, so "number" or "pending" is never a code. */
const BOOKING_CODE = String.raw`\b((?=[A-Z0-9-]*\d)[A-Z0-9][A-Z0-9-]{3,19})\b`;
/** A few words ("number is", "code:") between keyword and code, never past a clause break. */
const LEAD_IN = String.raw`\b[^.?!,;\n]{0,30}?`;

export const CONFIRMATION_PATTERNS = [
  // "confirmation number is ABC123"
  new RegExp(String.raw`confirmation${LEAD_IN}${BOOKING_CODE}`, 'i'),
  // "reference number: ABC123", "your reference is RZ-5521"
  new RegExp(String.raw`reference${LEAD_IN}${BOOKING_CODE}`, 'i'),
  // "booking number ABC123"
  new RegExp(String.raw`booking${LEAD_IN}${BOOKING_CODE}`, 'i'),
  // "your number is ABC123"
  new RegExp(String.raw`your\s*(?:number|id|code)\s*(?:is|:)\s*${BOOKING_CODE}`, 'i'),
];

/** Spelled-out waitlist places. */
export const ORDINAL_PLACES: Record<string, number> = {
  first: 1,
  second: 2,
  third: 3,
  fourth: 4,
  fifth: 5,
  sixth: 6,
  seventh: 7,
  eighth: 8,
  ninth: 9,
  tenth: 10,
};

/**
 * What makes a spelled ordinal the caller's place: said to them ("you're", "you'd be", "put you").
 * Without it a filler ("one second on the list") or a line about another party ("first on the
 * list is the Patel party") would read as a place.
 */
const PLACE_ANCHOR = String.raw`\byou(?:['’]?re|\s+are|['’]d\s+be|\s+would\s+be|['’]ll\s+be|\s+will\s+be)|\b(?:put|have|got)\s+you(?:\s+down)?(?:\s+as)?`;
const LIST = String.raw`on\s+(?:the\s+)?(?:wait\s*list|waiting\s+list|list|wait)|in\s+line`;

export const WAITLIST_PATTERNS = [
  // "put you on the waitlist"
  /(?:put|add)\s+(?:you\s+)?on\s+(?:the\s+)?(?:wait\s*list|waiting\s+list)/i,
  // "waitlist position 3"
  /(?:wait\s*list|waiting\s+list)\s*(?:position|number)?[:\s]*(\d+)/i,
  // "you're third on the list", "you'd be the fourth in line": the only pattern whose spelled
  // ordinal becomes a place (the `place` group).
  new RegExp(
    String.raw`(?:${PLACE_ANCHOR})\s+(?:the\s+)?(?<place>${Object.keys(ORDINAL_PLACES).join('|')})\b\s+(?:${LIST})`,
    'i'
  ),
  // "2nd on the list", "table A12 on the list": a digit place, as main reads it. The spelled words
  // keep main's waitlist reading (whole words only) but give no place here.
  /(\b(?:first|second|third|fourth|fifth)|\d+(?:st|nd|rd|th)?)\s+on\s+(?:the\s+)?(?:list|wait)/i,
];
