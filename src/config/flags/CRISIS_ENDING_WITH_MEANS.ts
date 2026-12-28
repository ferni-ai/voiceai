import type { FlagSpec } from '../flag-spec.js';

// off | on (#4631): the caller's own ending words ("i'm ending it", "i'm going to end it", "i'm done living") beside a lethal means in reach in one turn read the caller's own crisis: imminent (911 first) beside a car running in the garage, explicit (988 guidance) beside pills counted out or a bottle of them, a gun, a rope or blade, or standing on a height. Escalate-only. Off: reads as before. Read from process.env (safety/crisis-ending-with-means.ts, through crisis-own-raises.ts in detectCrisis).
export const CRISIS_ENDING_WITH_MEANS = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-28',
  issue: '#4631',
} as const satisfies FlagSpec;
