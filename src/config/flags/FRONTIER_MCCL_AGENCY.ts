import type { FlagSpec } from '../flag-spec.js';

// On: enables dual-loop MCCL/JAM memory policy credit assignment and human-agency thriving index on POST /api/bth/:userId/mccl-agency. Off: endpoint returns false with byte-identical off behavior.
export const FRONTIER_MCCL_AGENCY = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#5487',
  context:
    'Beyond-Frontier 2027 PR E: dual-loop MCCL/JAM memory policy credit assignment and human-agency thriving index.',
} as const satisfies FlagSpec;
