import type { FlagSpec } from '../flag-spec.js';

// On: enables continuous event-driven Global Workspace synthesis and autobiographical narrative continuity on POST /api/ambient-mode/sentient/workspace-event and GET /api/ambient-mode/sentient/narrative. Off: endpoints return false with byte-identical off behavior.
export const SENTIENT_GLOBAL_WORKSPACE = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-06-01',
  issue: '#5487',
  context:
    'Sentient Mind S2: event-driven background Global Workspace with restraint gating and autobiographical narrative continuity.',
} as const satisfies FlagSpec;
