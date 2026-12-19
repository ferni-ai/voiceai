/**
 * Which logger calls carry a phone number or an email address: the shapes the contact-details
 * ratchet (log-contact-keys-ratchet.test.ts) fails on (#5097). Split out, like log-name-shapes.ts,
 * so the shapes can be read without vitest.
 *
 * A phone number or an email address identifies a person, often someone other than the caller
 * (the person being texted or registered), so a log line carries whether there was one, never
 * the number or address. Two shapes, read with the same reader as the other log ratchets
 * (log-guard.ts):
 * - a contact key whatever its value is called: `phone`, `phoneNumber`, `email`, `toPhone`,
 *   `senderEmail`...;
 * - a contact value under any key or in a message: `to: contact.phone`, `${user.email}`.
 * Allowed: what log-guard's SHAPE allows (a length, a yes/no, `maskPhone(`/`redactPhone(`), a
 * comparison or a choice between two fixed values (`caller.phone === true`, `phone ? '***' :
 * undefined`), and the last four digits or fewer (`phone.slice(-4)`, and helpers that keep only
 * those: `tail(` in verify-phone-routes, `last4(` in checkin-replies, `maskPhoneNumber(` in
 * phone-attestation and admin-routes). A hash is allowed only when it is keyed (an HMAC with a
 * secret). An unkeyed hash or a partial mask of an address (`hashEmail(` in waitlist-routes,
 * `maskEmail(` in notification-delivery) can be undone by dictionary, so it is read as the value
 * itself; a keyed one is reviewed on a list.
 * Masks are matched by name, not by definition: `maskPhone(` has local copies that keep the first
 * four characters and the last two. #5105 makes one phone mask that the rest import.
 */
import {
  CALL,
  closing,
  type Logged,
  logged,
  SHAPE,
} from '../../agents/voice-agent-entry/__tests__/log-guard.js';
import type { Found } from './log-ratchet-lists.js';

/** A name that holds a phone number or an email address; not a yes/no about one (`hasPhone`). */
const CONTACT =
  /^(?!(?:has|is|should|needs|asked)[A-Z])(?:phone|phoneNumber|phone_number|e164|email|emailAddress|email_address|[a-z][\w$]*(?:Phone|Email)(?:Number|Address)?)$/;

/** The last four digits or fewer: `phone.slice(-4)`, or a helper above that keeps only those. */
const LAST_DIGITS = /\.slice\(\s*-[1-4]\s*\)$|^(?:tail|last4|maskPhoneNumber)\(/;

/** A yes/no or a fixed choice about the value, not the value: `a === b`, `phone ? '***' : undefined`. */
const FIXED =
  /^[\w$.?!\s]+[!=]==\s*(?:[\w$.]+|'[^']*')$|^[\w$.?!\s]+\?\s*(?:'[^']*'|undefined|null)\s*:\s*(?:'[^']*'|undefined|null)$/;

/** The references a value reads, without the functions it calls: `hashEmail(user.email)` -> user.email. */
const references = (value: string): string[] =>
  [...value.matchAll(/(?<![\w$.])[\w$]+(?:\??\.[\w$]+)*(?!\s*\(|[\w$])/g)].map((m) => m[0]);

const leaf = (ref: string): string => /([\w$]+)$/.exec(ref)?.[1] ?? '';

function isContactValue(v: Logged): boolean {
  const value = v.value.trim();
  if (!value || v.kind === 'spread' || SHAPE.test(value)) return false;
  if (LAST_DIGITS.test(value) || FIXED.test(value)) return false;
  if (/^(['"])[\s\S]*\1$/.test(value) && v.kind !== 'interpolation') return false; // a literal
  if (v.kind !== 'interpolation' && CONTACT.test(v.key ?? '')) {
    return !/^(?:null|undefined)$/.test(value) && !/^(?:has|is)[A-Z]/.test(leaf(value));
  }
  return references(value).some((ref) => CONTACT.test(leaf(ref)));
}

const squash = (s: string): string => s.replace(/\s+/g, ' ');

/** The logger calls in `source` that carry a phone number or an email address. */
export function contactLogsIn(source: string): Found[] {
  const found: Found[] = [];
  for (const m of source.matchAll(CALL)) {
    const open = (m.index ?? 0) + m[0].length - 1;
    const call = source.slice(open, closing(source, open) + 1);
    for (const v of logged(call)) {
      if (!isContactValue(v)) continue;
      const value = v.value.trim();
      const what =
        v.kind === 'interpolation' ? `\${${value}}` : v.key ? `${v.key}: ${value}` : value;
      found.push({ line: source.slice(0, open).split('\n').length, what: squash(what) });
    }
  }
  return found;
}
