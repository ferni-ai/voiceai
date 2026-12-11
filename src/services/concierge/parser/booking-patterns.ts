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

/**
 * Spelled ordinals that mark a waitlist. They never give a place: which phrasings say a place to
 * the caller is open-ended, so spelled-ordinal places are left to #4977.
 */
const ORDINALS = 'first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth';

export const WAITLIST_PATTERNS = [
  // "put you on the waitlist"
  /(?:put|add)\s+(?:you\s+)?on\s+(?:the\s+)?(?:wait\s*list|waiting\s+list)/i,
  // "waitlist position 3"
  /(?:wait\s*list|waiting\s+list)\s*(?:position|number)?[:\s]*(\d+)/i,
  // "third on the list", "seventh in line": a waitlist, whole words only so "one second" or
  // "millisecond" never count. "2nd on the list", "table A12 on the list": a digit place, as
  // main reads it. One pattern, so the first of either in a reply is the one read.
  new RegExp(
    String.raw`\b(?:${ORDINALS})\b\s+(?:on\s+(?:the\s+)?(?:list|wait)|in\s+line)|\d+(?:st|nd|rd|th)?\s+on\s+(?:the\s+)?(?:list|wait)`,
    'i'
  ),
];
