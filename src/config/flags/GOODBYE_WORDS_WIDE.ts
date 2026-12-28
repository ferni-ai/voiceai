import type { FlagSpec } from '../flag-spec.js';

// on: the farewell watcher also reads common sign-offs as goodbyes: "good bye", "I'm gonna go", "I'm heading out", "peace", "night" from the caller; "see ya", "later, Seth", "sleep well", "until next time" from Ferni (goodbye-phrases.ts, #6437).
export const GOODBYE_WORDS_WIDE = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-28',
  issue: '#6437',
} as const satisfies FlagSpec;
