import type { FlagSpec } from '../flag-spec.js';

// on: no "I mean,"/"actually," repair glued onto a reply's opening (sonic-micro-disfluency.ts), a thinking beat only where it neither stacks on a lead-in nor leaves a capital, at most one canned start ("Oh,", "Well,", "Um,") in four replies whoever adds it, and micro-speech notes that name no stock lead-in (human-micro-speech.ts). Read in agents/multi-agent/natural-transitions.ts.
export const NATURAL_TRANSITIONS = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-06-15',
  issue: '#6302',
} as const satisfies FlagSpec;
