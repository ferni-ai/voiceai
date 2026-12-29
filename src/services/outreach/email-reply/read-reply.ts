/**
 * Turns one message from the reply mailbox into a reply we can act on, or says
 * why not. Pure: whose token it is, and whether the sender is that member, are
 * checked by the caller.
 *
 * @module services/outreach/email-reply/read-reply
 */
import { headersOf, type MailMessage } from './gmail-message.js';
import { replyTextOf } from './reply-text.js';
import { provenSender } from './sender-proof.js';

export interface EmailReply {
  /** From the private reply address it was sent to (reply-address.ts). */
  token: string;
  /** The proven sender, lower-case. */
  from: string;
  text: string;
  subject: string;
  /** For answering in the same thread; absent when the sender's mail app sent none. */
  messageId?: string;
  references: string;
}

export type NotAReply = 'no_token' | 'automatic' | 'sender_not_proven' | 'no_words';

const TOKEN = /\+r_([0-9a-f]{32})@/gi;

/** The one token it was addressed to; two different ones is nobody's reply. */
function tokenOf(message: MailMessage): string | undefined {
  const addressed = ['Delivered-To', 'To', 'Cc'].flatMap((h) => headersOf(message.payload, h));
  const tokens = new Set(
    addressed.flatMap((value) => [...value.matchAll(TOKEN)].map((m) => m[1].toLowerCase()))
  );
  return tokens.size === 1 ? [...tokens][0] : undefined;
}

/** Out-of-office notes, bounces and lists: answering one can start a loop. */
function isAutomatic({ payload }: MailMessage): boolean {
  const first = (name: string): string | undefined =>
    headersOf(payload, name)[0]?.trim().toLowerCase();
  return (
    (first('Auto-Submitted') ?? 'no') !== 'no' ||
    /^(?:bulk|junk|list|auto_reply)$/.test(first('Precedence') ?? '') ||
    ['X-Autoreply', 'X-Autorespond', 'List-Id'].some((name) => first(name) !== undefined) ||
    first('Return-Path') === '<>' ||
    /\b(?:mailer-daemon|postmaster)@/.test(first('From') ?? '')
  );
}

export function readReply(message: MailMessage): EmailReply | { skipped: NotAReply } {
  const token = tokenOf(message);
  if (!token) return { skipped: 'no_token' };
  if (isAutomatic(message)) return { skipped: 'automatic' };
  const from = provenSender(message);
  if (!from) return { skipped: 'sender_not_proven' };
  const text = replyTextOf(message.payload);
  if (!text) return { skipped: 'no_words' };
  const first = (name: string): string => headersOf(message.payload, name)[0]?.trim() ?? '';
  const messageId = first('Message-ID') || undefined;
  return {
    token,
    from,
    text,
    subject: first('Subject'),
    messageId,
    references: first('References'),
  };
}
