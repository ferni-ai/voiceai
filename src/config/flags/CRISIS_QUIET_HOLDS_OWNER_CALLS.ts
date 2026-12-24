import type { FlagSpec } from '../flag-spec.js';

// on: a call Ferni starts to the owner's own number waits out the CRISIS_QUIET_DAYS window that hadCrisisWithin reads (services/safety/owner-call-quiet.ts): proactive calls when scheduled and again at the dial, persona-voice calls, conversational calls, and the app's ring (whose 7-day check becomes this one). Their own "call me", a crisis text's "call me" and a reminder they set themselves still ring. A failed read holds the call. Off: main.
export const CRISIS_QUIET_HOLDS_OWNER_CALLS = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-06-17',
  issue: '#3677',
  context:
    'Safety: pairs with CRISIS_QUIET_FROM_GATE (what starts the window). Seth decides before on. Never just delete.',
} as const satisfies FlagSpec;
