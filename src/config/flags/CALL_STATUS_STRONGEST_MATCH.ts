import type { FlagSpec } from '../flag-spec.js';

// on: callStatus picks the call by its strongest evidence (services/outreach/call-recall.ts): a contact's number beats a shared word, so "my dad" (Sam) never answers with Sam's Club, and words that fit calls to two different people or places ask which one. Off: any shared word matches, as before.
export const CALL_STATUS_STRONGEST_MATCH = {
  default: 'off',
  owner: 'outreach',
  kind: 'experiment',
  expires: '2027-03-04',
  issue: '#3163',
} as const satisfies FlagSpec;
