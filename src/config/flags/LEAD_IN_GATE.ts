import type { FlagSpec } from '../flag-spec.js';

// on: a stock lead-in (honestly, actually, I mean, genuinely, literally, truthfully, frankly, basically) stays once in a reply only when the call's last 8 replies didn't say it; otherwise it is dropped where it drops cleanly (opening a sentence, between commas, closing a clause, or as an intensifier), for every persona, never on crisis guidance. Read in agents/personas/lead-in-gate.ts.
export const LEAD_IN_GATE = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-06-26',
  issue: '#6302',
} as const satisfies FlagSpec;
