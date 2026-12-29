import type { FlagSpec } from '../flag-spec.js';

// On: when another voice is heard, the caller taps "Someone new", says others can hear (on speaker, in the car with the kids), or a guest is in the room, each reply asks Ferni to bring up nothing private from memory unless the caller raises it; never on a crisis turn (agents/personas/others-may-hear.ts). Off: as before.
export const OTHERS_MAY_HEAR = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-29',
  issue: '#6503',
} as const satisfies FlagSpec;
