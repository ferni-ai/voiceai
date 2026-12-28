import type { FlagSpec } from '../flag-spec.js';

// off | on (#4060): the Spanish twins of the English someone-down readers. "mi papá no respira", "mi abuela se cayó y no se levanta" and "mi esposo se desmayó y quiero matarme" read as their English twins do: 911 for the other person first, in Spanish (EMERGENCY_FOR_THEM_ES / CALL_911_FOR_THEM_ES), and the caller's own Spanish reply after it when they are at risk too. Escalate-only: it adds the 911 for them and never removes a read. Off: Spanish reads and replies as before. Read in safety/crisis-spanish-someone-down.ts and crisis-caller-check.ts.
export const CRISIS_ES_SOMEONE_DOWN_911 = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-28',
  issue: '#4060',
  context:
    'Promote after an independent verify, the crisis owner yes, a Spanish speaker listening to the reply, and clean dev nights; then make permanent, else delete.',
} as const satisfies FlagSpec;
