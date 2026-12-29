import type { FlagSpec } from '../flag-spec.js';

// on: the persona a member replied to answers in the same email thread (services/outreach/email-reply/answer-reply.ts). Off: the reply is kept on their thread and nobody answers. The crisis read and its reply run with EMAIL_INBOUND, on or off here. Read by the UI server. Needs EMAIL_INBOUND.
export const EMAIL_REPLY = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-28',
  issue: '#6375',
} as const satisfies FlagSpec;
