import type { FlagSpec } from '../flag-spec.js';

// on (with CALL_HOURS_GUARD=on): a "call me" text from the account's own verified phone gets "Want me to call you now?", and a YES within ten minutes places the call through callUserAdapter.call (the same path as asking in a call); the reply says it is ringing or scheduled. A crisis text that asks for a call still rings at once. Off = no call, and the reply claims none (services/outreach/sms-call-me.ts). Read by the UI server.
export const SMS_CALL_ME = {
  default: 'off',
  owner: 'outreach',
  kind: 'experiment',
} as const satisfies FlagSpec;
