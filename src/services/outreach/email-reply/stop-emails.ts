/**
 * A member's email that asks for no more emails.
 *
 * @module services/outreach/email-reply/stop-emails
 */
import { readOutreachConsent, writeOutreachConsent } from '../outreach-consent.js';

/** Said around the request, not part of it. Anchored, so a story about someone else's emails isn't one. */
const BEFORE =
  /^(?:(?:hi|hey|hello|dear)\b[^,]{0,30}, *)?(?:(?:and|but|ok|okay|so|just|please|kindly|can you|could you|would you|will you|i want to|i want you to|i(?:'d| would) like to|i(?:'d| would) like you to|i wish to|how do i),? +)*/;
const AFTER = /(?:,? *(?:please|thanks|thank you|now|immediately|asap|ferni))*$/;

const LIST = '(?:your|this|the|these|all)(?: (?:e-?mail|e-?mails|e-?mailing|mailing))?(?: lists?)?';
const STOP_EMAILS = new RegExp(
  `^(?:${[
    `unsubscribe(?: me)?(?: from ${LIST})?`,
    'opt(?: me)? out(?: of (?:your |these |the |all )?e-?mails)?',
    `(?:take|remove) me(?: off| from| off of)(?: of)? ${LIST}`,
    'remove me',
    '(?:stop|quit) (?:e-?mailing|contacting|sending)(?: me)?(?: (?:these |any |any more |your )?e-?mails)?',
    "(?:don't|do not) (?:e-?mail|contact) me(?: again| any ?more)?",
    '(?:no more|stop(?: the| these| all| your)?) e-?mails',
  ].join('|')})$`
);

/** One line of the email asks for no more emails, or "stop" is all it says. */
export function asksToStop(text: string): boolean {
  const lines = text
    .toLowerCase()
    .replace(/’/g, "'")
    .split(/[.!?;\n]+/)
    .map((line) => line.trim().replace(BEFORE, '').replace(AFTER, '').trim());
  const said = lines.filter(Boolean);
  return (said.length === 1 && said[0] === 'stop') || said.some((line) => STOP_EMAILS.test(line));
}

/** Ferni starts no more emails to them; an answer to one of theirs still goes. */
export async function stopEmails(userId: string): Promise<void> {
  const { channels } = await readOutreachConsent(userId);
  await writeOutreachConsent(userId, { channels: channels.filter((c) => c !== 'email') });
}
