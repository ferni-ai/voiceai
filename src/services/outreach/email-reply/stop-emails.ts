/**
 * A member's email that asks for no more emails.
 *
 * @module services/outreach/email-reply/stop-emails
 */
import { readOutreachConsent, writeOutreachConsent } from '../outreach-consent.js';

const STOP_EMAILS =
  /^(?:please )?(?:unsubscribe(?: me)?|(?:stop|quit) (?:e-?mailing|sending)(?: me)?(?: (?:these )?e-?mails)?|(?:no more|stop(?: the| these| all)?) e-?mails)(?: please)?$/;

/** One line of the email asks for no more emails, or "stop" is all it says. */
export function asksToStop(text: string): boolean {
  const lines = text.split(/[.!?;\n]+/).map((line) => line.trim().toLowerCase());
  const said = lines.filter(Boolean);
  return (said.length === 1 && said[0] === 'stop') || said.some((line) => STOP_EMAILS.test(line));
}

/** Ferni starts no more emails to them; an answer to one of theirs still goes. */
export async function stopEmails(userId: string): Promise<void> {
  const { channels } = await readOutreachConsent(userId);
  await writeOutreachConsent(userId, { channels: channels.filter((c) => c !== 'email') });
}
