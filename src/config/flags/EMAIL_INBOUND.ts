import type { FlagSpec } from '../flag-spec.js';

// on: /api/jobs/email-replies reads the reply mailbox (EMAIL_REPLY_MAILBOX_CREDENTIALS, that mailbox's own sign-in) and keeps a member's proven reply on their conversation thread (services/outreach/email-reply/collect-replies.ts). A reply that reads as a crisis gets the crisis reply. Off: the job reads nothing. Read by the UI server. Needs EMAIL_REPLY_ADDRESS, which puts the address on the emails.
export const EMAIL_INBOUND = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-28',
  issue: '#6375',
} as const satisfies FlagSpec;
