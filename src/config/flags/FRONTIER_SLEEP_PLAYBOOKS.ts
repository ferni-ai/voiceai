import type { FlagSpec } from '../flag-spec.js';

// On: enables Titans-style KL surprise-gated memory encoding and overnight hippocampal sleep-time playbook distillation on /api/twin/{surprise-gate,sleep-consolidation}. Off: endpoints return false with byte-identical off behavior.
export const FRONTIER_SLEEP_PLAYBOOKS = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#5487',
  context:
    'Frontier 2027 PR 3: surprise-gated memory encoding and sleep-time procedural playbook distillation.',
} as const satisfies FlagSpec;
