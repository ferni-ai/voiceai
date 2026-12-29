import type { FlagSpec } from '../flag-spec.js';

// on: an email Ferni sends to a member's own verified address carries a private reply address (services/outreach/email-reply/reply-address.ts), so their answer can be matched to them. Needs EMAIL_REPLY_MAILBOX, the mailbox replies land in. Mail to anyone else, or when the address can't be saved, keeps EMAIL_REPLY_TO. Read by the UI server and the LiveKit agent, which both send email.
export const EMAIL_REPLY_ADDRESS = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-28',
  issue: '#6375',
} as const satisfies FlagSpec;
