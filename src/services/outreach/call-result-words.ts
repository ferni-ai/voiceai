/**
 * Small wording helpers for the call-result report-back (#2947): say the contact
 * the way the owner would hear it, and stamp the time in the owner's timezone.
 *
 * @module services/outreach/call-result-words
 */

import { contactForOwner, inOwnerWords } from '../../utils/contact-as-said.js';
import type { OnBehalfCallRequest } from '../../tools/domains/telephony/index.js';

/** What a notification step actually did, so the summary log reports it honestly. */
export type StepOutcome = 'sent' | 'failed' | 'skipped';

/**
 * The contact a push or email names. `name` is main's (the saved name, else what the owner
 * asked for, in their words): the crisis and money lines and their screens match it. `said`
 * is how Ferni's own lines say them (CONTACT_NAME_AS_SAID: "your mom", also for "Sam's mom"
 * on Sam's call; off, `name`). `asked` is the same for the saved name, else what was asked
 * for as typed (the stores' and lifecycle's name; off, as given).
 */
export function reportContact(
  request: Pick<OnBehalfCallRequest, 'resolvedContact' | 'contactQuery' | 'userName'>
): { name: string; said: string; asked: string } {
  const saved = request.resolvedContact?.name;
  const name = saved || contactForOwner(request.contactQuery);
  const owner = (n: string): string => inOwnerWords(n, undefined, request.userName);
  return { name, said: owner(name), asked: owner(saved || request.contactQuery) };
}

/** "Tuesday, October 27 at 3:05 PM" in the owner's timezone; '' when it is unknown or invalid. */
export function completedAtFor(timeZone: string | undefined, at = new Date()): string {
  if (!timeZone) return '';
  try {
    return at.toLocaleString('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZone,
    });
  } catch {
    return '';
  }
}
