/**
 * The private reply address on an email Ferni sends to a member
 * (`mailbox+r_<token>@domain`), so their answer can be matched to them.
 *
 * Only for mail to the member's own verified address. Ferni also emails other
 * people for a member under the member's userId; a private address there would
 * let that person's reply pass as the member's, so they never get one.
 *
 * @module services/outreach/email-reply/reply-address
 */
import { randomBytes } from 'node:crypto';
import { flagOn } from '../../../config/env-flag.js';
import { withTimeout } from '../../../utils/async.js';
import { createLogger } from '../../../utils/safe-logger.js';
import { verifiedEmailOf } from '../verified-email.js';
import { saveReplyToken, type ReplyTokenOwner } from './reply-token-store.js';

const log = createLogger({ module: 'email-reply-address' });

/** The email waits at most this long for its reply address, then goes without one. */
const PREPARE_MS = 3000;

const MAILBOX = /^([a-z0-9._-]+)@([a-z0-9-]+(?:\.[a-z0-9-]+)+)$/i;

const sameAddress = (a: string, b: string): boolean =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

const withToken = (local: string, domain: string, token: string): string =>
  `${local}+r_${token}@${domain}`;

/**
 * The private address a message came to, for answering someone who isn't the member: what
 * they write back is read again. It tells them nothing new; they wrote to it.
 */
export function addressWrittenTo(token: string): string | undefined {
  const mailbox = MAILBOX.exec(process.env.EMAIL_REPLY_MAILBOX?.trim() ?? '');
  return mailbox ? withToken(mailbox[1], mailbox[2], token) : undefined;
}

async function mintReplyAddress(
  to: string,
  owner: ReplyTokenOwner,
  local: string,
  domain: string
): Promise<string | undefined> {
  const own = await verifiedEmailOf(owner.userId);
  if (!own || !sameAddress(own, to)) return undefined;
  // hex: some mail servers lower-case the part before the @
  const token = randomBytes(16).toString('hex');
  await saveReplyToken(token, owner, new Date());
  return withToken(local, domain, token);
}

/**
 * The private reply address for this email, or undefined to keep the usual
 * Reply-To (flag off, no mailbox set, not the member's own address, or it
 * couldn't be saved in time). Never throws: the email matters more.
 */
export async function privateReplyAddress(
  to: string,
  owner: ReplyTokenOwner
): Promise<string | undefined> {
  if (!flagOn('EMAIL_REPLY_ADDRESS')) return undefined;
  const mailbox = MAILBOX.exec(process.env.EMAIL_REPLY_MAILBOX?.trim() ?? '');
  if (!mailbox) {
    log.warn('EMAIL_REPLY_ADDRESS is on but EMAIL_REPLY_MAILBOX is not a plain address');
    return undefined;
  }
  try {
    return await withTimeout(mintReplyAddress(to, owner, mailbox[1], mailbox[2]), PREPARE_MS);
  } catch (error) {
    log.warn({ error: String(error) }, 'No private reply address; sent with the usual one');
    return undefined;
  }
}
