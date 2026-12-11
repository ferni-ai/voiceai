/**
 * The one phone mask. Every log line, screen and model prompt that shows a phone
 * number shows it through this function, so a reader of any call knows what it keeps:
 * the last `keep` digits and nothing else, after `***`.
 *
 * It keeps no leading digits: on a +1 number, "first 4" kept two area-code digits, and
 * a country code narrows where someone lives. A display format, if a screen wants one,
 * is built on top of this output.
 *
 * @module utils/privacy/phone-mask
 */

/** Digits shown by default: the last four, the usual "ending in" rule. */
export const PHONE_MASK_KEEP = 4;

/**
 * `***` plus the last `keep` digits of `phone`. Input with no more than `keep` digits
 * (empty, "anonymous", an extension) gives `***` alone: showing every digit is not a mask.
 */
export function maskPhone(phone: string | null | undefined, keep = PHONE_MASK_KEEP): string {
  const digits = (phone ?? '').replace(/\D/g, '');
  // keep <= 0 shows nothing: slice(-0) would return every digit
  return keep > 0 && digits.length > keep ? `***${digits.slice(-keep)}` : '***';
}
