import type { FlagSpec } from '../flag-spec.js';

// on: after a handoff the teammate's first line names only a held action still waiting on a yes,
// never re-asks the caller's earlier asks ("Still want that?"), is told it now owns what is open
// (no teasing the last persona for dropping it), and gives no word back to the persona who has
// left (agents/multi-agent/handoff-desk.ts, family-table.ts). Off: as before.

export const HANDOFF_CLEAR_ROLES = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-28',
  issue: '#6426',
} as const satisfies FlagSpec;
