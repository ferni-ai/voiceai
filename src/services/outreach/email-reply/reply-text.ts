/**
 * What the person wrote in their reply, without the email they were answering.
 * When unsure it keeps text: a line too many is harmless, a lost line could be
 * the one that says they are in danger.
 *
 * @module services/outreach/email-reply/reply-text
 */
import { headersOf, type MailPart } from './gmail-message.js';

/** Longer than anyone types; keeps one email from filling a prompt. */
const MAX_CHARS = 10_000;
const MAX_HTML = 200_000;

/** Outlook quotes without ">": everything from here down is the earlier email. */
const OUTLOOK_QUOTE = /^(?:-{3,} ?Original Message ?-{3,}|_{20,})$|^From: .+\n(?:Sent|Date): .+$/im;
/** "On Mon, Dec 28, 2026 at 9:00 AM Ferni <x@y> wrote:", which may wrap onto a second line. */
const ATTRIBUTION = /^On [^\n]{6,200}(?:\n[^\n]{0,200})?\bwrote:$(?=\s*(?:^>|(?![\s\S])))/gm;
const PHONE_SIGNATURE = /^(?:Sent from my [^\n]{1,40}|Get Outlook for (?:iOS|Android)[^\n]*)$/gm;

function decode(part: MailPart): string {
  const bytes = Buffer.from(part.body?.data ?? '', 'base64url');
  const charset = /charset="?([\w.:-]+)/i.exec(headersOf(part, 'Content-Type')[0] ?? '')?.[1];
  try {
    return new TextDecoder(charset ?? 'utf-8').decode(bytes);
  } catch {
    return bytes.toString('utf8'); // a charset nobody knows
  }
}

/** The first part of this type that is a body, not an attachment. */
function bodyOf(part: MailPart, mimeType: string): string | undefined {
  if (part.mimeType === mimeType && !part.filename && part.body?.data) return decode(part);
  for (const child of part.parts ?? []) {
    const found = bodyOf(child, mimeType);
    if (found !== undefined) return found;
  }
  return undefined;
}

const ENTITIES: Readonly<Record<string, string>> = {
  ...{ '&nbsp;': ' ', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&amp;': '&' },
};

/** Quotes nest, so the innermost go first; what was written between two quotes stays. */
function withoutBlockquotes(html: string): string {
  const inner = html.replace(/<blockquote\b(?:(?!<blockquote\b)[\s\S])*?<\/blockquote>/gi, '');
  return inner === html ? html : withoutBlockquotes(inner);
}

function textOfHtml(html: string): string {
  return withoutBlockquotes(html.slice(0, MAX_HTML))
    .replace(/<(style|script|head)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/<br\b[^>]*>|<\/(?:p|div|li|tr|h\d)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(?:nbsp|lt|gt|quot|#39|amp);/g, (entity) => ENTITIES[entity]);
}

function withoutQuotes(text: string): string {
  const lines = text.replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '');
  const outlook = lines.search(OUTLOOK_QUOTE);
  return (outlook > 0 ? lines.slice(0, outlook) : lines)
    .replace(ATTRIBUTION, '')
    .replace(/^>.*$/gm, '')
    .replace(PHONE_SIGNATURE, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** The person's own words; empty when there are none. */
export function replyTextOf(payload: MailPart): string {
  const html = (): string => textOfHtml(bodyOf(payload, 'text/html') ?? '');
  return withoutQuotes(bodyOf(payload, 'text/plain') ?? html()).slice(0, MAX_CHARS);
}
