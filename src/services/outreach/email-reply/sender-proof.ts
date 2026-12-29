/**
 * Who an email is really from. A From line is typed by the sender, so it counts
 * only when Gmail, on receiving the message, checked that domain's own signature
 * and wrote the result at the top.
 *
 * @module services/outreach/email-reply/sender-proof
 */
import { headersOf, type MailMessage } from './gmail-message.js';

/** Gmail's name on the result it writes itself; anyone can add a header under another name. */
const RECEIVER = 'mx.google.com';

const ADDRESS = /^[^\s<>"'(),;:@]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/;

/** The one address in a From line, lower-case; undefined for none, several or a malformed one. */
function onlyAddress(from: string): string | undefined {
  const bare = from.replace(/"(?:[^"\\]|\\.)*"/g, '').trim();
  const address = (/^[^<>,]*<([^<>]+)>$/.exec(bare)?.[1] ?? bare).trim().toLowerCase();
  return ADDRESS.test(address) ? address : undefined;
}

/**
 * The checks in Gmail's result, one string each ("dmarc=pass header.from=x.com").
 * Quoted text and comments go first: they can hold words the sender chose.
 */
function checksOf(result: string): string[] {
  const plain = result.replace(/"(?:[^"\\]|\\.)*"/g, '').replace(/\([^()]*\)/g, ' ');
  const [receiver, ...checks] = plain.split(';').map((s) => s.replace(/\s+/g, ' ').trim());
  return receiver === RECEIVER ? checks.map((c) => c.toLowerCase()) : [];
}

/** DMARC passed for this domain; for a domain that publishes no DMARC, its own DKIM signature. */
function provenFor(domain: string, checks: readonly string[]): boolean {
  const has = (check: string, field: string): boolean => check.split(' ').includes(field);
  const dmarc = checks.filter((c) => c.startsWith('dmarc='));
  if (dmarc.length > 0) {
    return dmarc.every((c) => has(c, 'dmarc=pass') && has(c, `header.from=${domain}`));
  }
  return checks.some(
    (c) => has(c, 'dkim=pass') && (has(c, `header.i=@${domain}`) || has(c, `header.d=${domain}`))
  );
}

/** The sender's address when Gmail proved it, else undefined. */
export function provenSender(message: MailMessage): string | undefined {
  const from = headersOf(message.payload, 'From');
  const sender = from.length === 1 ? onlyAddress(from[0]) : undefined;
  // The receiver adds its result above everything the message arrived with
  const result = headersOf(message.payload, 'Authentication-Results')[0];
  if (!sender || !result) return undefined;
  return provenFor(sender.slice(sender.indexOf('@') + 1), checksOf(result)) ? sender : undefined;
}
