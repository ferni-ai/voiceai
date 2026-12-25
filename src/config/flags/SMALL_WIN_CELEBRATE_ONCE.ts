import type { FlagSpec } from '../flag-spec.js';

// on: a small win is marked celebrated once its celebration is injected, so the next turn offers a different win or none (trust-builders.ts), and follow-through needs a completion signal: "I told him" or "I didn't call" is not a win (small-wins.ts)
export const SMALL_WIN_CELEBRATE_ONCE = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-06-17',
  issue: '#1515',
  context:
    'Nothing marked a small win celebrated, so the same win was offered again on every turn for 30 minutes, and loose follow-through patterns ("I told him", "I made dinner", "I didn\'t call") counted as wins.',
} as const satisfies FlagSpec;
