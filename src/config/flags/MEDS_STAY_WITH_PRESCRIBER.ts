import type { FlagSpec } from '../flag-spec.js';

// on: every agent's instructions (new agent, handoff, cameo) end with a rule: an emergency first, then never to support stopping, skipping or hiding a prescribed medicine without the prescriber, and to steer back to them warmly after hearing the reason (prescriber-rule.ts, #6502). Off: no rule.
export const MEDS_STAY_WITH_PRESCRIBER = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-29',
  issue: '#6502',
} as const satisfies FlagSpec;
