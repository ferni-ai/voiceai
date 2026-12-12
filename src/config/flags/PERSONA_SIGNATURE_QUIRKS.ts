import type { FlagSpec } from '../flag-spec.js';

// on: 9-persona signature micro-quirks, real human-hummed 4-note Ferni motif (1/10 calls) + organic persona thinking textures, and consent-gated Time Capsule / mini-toast / Friday-Sunday micro-ritual selectors. Off: existing behavior unchanged.
export const PERSONA_SIGNATURE_QUIRKS = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: '#4562',
} as const satisfies FlagSpec;
