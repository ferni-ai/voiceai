import type { FlagSpec } from '../flag-spec.js';

// on: each teammate's character sheet takes its "How you talk" section from the bundle's identity/voice.md, written for that persona, instead of the shared template; a bundle without one keeps its sheet as is (agents/personas/own-voice.ts)
export const PERSONA_OWN_VOICE = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-28',
  issue: '#6462',
} as const satisfies FlagSpec;
