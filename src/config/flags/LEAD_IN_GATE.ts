import type { FlagSpec } from '../flag-spec.js';

// on: the stock lead-ins (honestly, actually, I mean, genuinely, literally, truthfully, frankly, basically) share one allowance: the first stays only when the call's last 8 replies said none of them, and the rest are dropped where they drop cleanly (opening a sentence, between commas, closing a clause, or as an intensifier), for every persona, never on crisis guidance. Read in agents/personas/lead-in-gate.ts.
export const LEAD_IN_GATE = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-06-15',
  issue: '#6302',
} as const satisfies FlagSpec;
