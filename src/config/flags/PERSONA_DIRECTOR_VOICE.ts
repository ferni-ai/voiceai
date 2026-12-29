import type { FlagSpec } from '../flag-spec.js';

// on: a line the director writes in a teammate's voice (handoff arrivals and handovers, cue lines) gets how that teammate talks from their bundle's character-spark.md, not one stock sentence, and the legends are written as themselves, not as Ferni (personas/voice-print.ts, speech/direction/cue-say.ts)
export const PERSONA_DIRECTOR_VOICE = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-28',
  issue: '#6460',
} as const satisfies FlagSpec;
