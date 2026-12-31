/**
 * The waiting list invite (scripts/waitlist-invite.ts): one email, the same for
 * everyone, so nothing about the person goes into the body. It is 'bulk' mail
 * (they could opt out of it), so it carries List-Unsubscribe to the From mailbox,
 * which a person reads.
 */
import { BRAND_TEXT_PRIMARY, getPersonaColor } from '../src/config/brand-colors.js';
import { configuredEmailFrom } from '../src/config/house-facts.js';
import type { OutgoingEmail } from '../src/types/email-sender.js';

export const INVITE_SUBJECT = "You're off the waiting list 🌿";
const APP_URL = 'https://app.ferni.ai';

const PARAGRAPHS = [
  'Hi there,',
  "Remember putting your name down for Ferni? We do. The wait is over, and you're in.",
  'Ferni is a friend you talk to out loud. Think through a big decision, vent about your week, practice a hard conversation, or just say hi on a slow evening. He remembers what matters to you, so your second chat is better than your first, and your tenth is better still.',
];
const NUDGES = [
  "Tell him one thing that's been on your mind this week.",
  "Ask him what he'd do in your shoes.",
  'Tell him something to remember for next time, then see if he does.',
];
const AFTER = [
  "Sign in with this email address and you'll go straight in, no line, no code. It's free, and because you waited for us, you're a founding member.",
  'Thanks for your patience. It genuinely meant a lot to us.',
];
const SIGNOFF = 'Seth and the Ferni team';
const SAFETY =
  "Ferni is a companion, not an emergency service. If you're ever in danger, call or text 988 in the US, or your local emergency number.";
const WHY =
  "You're getting this because you joined the Ferni waiting list. Don't want emails from us? Reply \"unsubscribe\" and we'll take you off.";

export function buildInviteEmail(to: string): OutgoingEmail {
  const mailbox = configuredEmailFrom() ?? 'hello@ferni.ai';
  const green = getPersonaColor('ferni');
  const text = [
    ...PARAGRAPHS,
    "Your first five minutes, if you'd like a nudge:",
    NUDGES.map((n, i) => `${i + 1}. ${n}`).join('\n'),
    `Come say hi: ${APP_URL}`,
    ...AFTER,
    SIGNOFF,
    '--',
    SAFETY,
    WHY,
  ].join('\n\n');
  const p = (s: string): string => `<p style="margin:16px 0;color:#4a4540">${s}</p>`;
  const html = `<!DOCTYPE html>
<html><body style="font-family:-apple-system,system-ui,sans-serif;line-height:1.7;color:${BRAND_TEXT_PRIMARY};background:#FFFDFB;margin:0">
<div style="display:none;max-height:0;overflow:hidden">Ferni saved you a seat. Come say hi.</div>
<div style="max-width:520px;margin:32px auto;padding:0 20px">
<div style="background:#fff;border:1px solid #e8e2da;border-radius:16px;padding:32px">
<h1 style="font-size:24px;margin:0 0 8px;color:${BRAND_TEXT_PRIMARY}">You're in! 🌿</h1>
${PARAGRAPHS.map(p).join('\n')}
${p("Your first five minutes, if you'd like a nudge:")}
<ol style="color:#4a4540;padding-left:20px">${NUDGES.map((n) => `<li style="margin:6px 0">${n}</li>`).join('')}</ol>
<a href="${APP_URL}" style="display:block;background:${green};color:#fff;text-decoration:none;padding:14px 28px;border-radius:10px;font-size:16px;font-weight:600;text-align:center;margin:24px 0">Come say hi</a>
${AFTER.map(p).join('\n')}
${p(SIGNOFF)}
</div>
<p style="font-size:12px;color:#9a9590;margin:20px 8px">${SAFETY}</p>
<p style="font-size:12px;color:#9a9590;margin:8px">${WHY}</p>
</div></body></html>`;
  return {
    to,
    fromName: 'Ferni',
    subject: INVITE_SUBJECT,
    text,
    html,
    kind: 'bulk',
    unsubscribe: { mailto: mailbox },
    tags: ['waitlist-invite'],
  };
}
