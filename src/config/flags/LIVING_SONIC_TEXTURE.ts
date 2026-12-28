import type { FlagSpec } from '../flag-spec.js';

// on: Unlocks elastic Sonic-3 conversational turn lengths (12-22 word volleys + 18-36 word playful riffs), real Sonic-3 [laughter] beats on funny turns, natural spoken micro-hesitations/self-repairs, and distinct per-persona cadence signatures. Read in agents/multi-agent/human-micro-speech.ts.
export const LIVING_SONIC_TEXTURE = {
  default: 'off',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;
