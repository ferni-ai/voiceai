import type { FlagSpec } from '../flag-spec.js';

// On: enables Sleep-Time Self-Critique Trajectory Distillation (STT) on POST /api/agents/cognitive-loop/consolidate, replaying low-uplift/barge-in/rupture turns into golden playbooks and cautions. Off: lowUpliftTraces are ignored with byte-identical off behavior.
export const FRONTIER_SLEEP_TRAJECTORY_DISTILLER = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#5487',
  context:
    'Beyond-Frontier 2027 PR F: overnight self-critique trajectory distillation (STT) converting low-uplift/interrupted turns into golden playbooks and cautions.',
} as const satisfies FlagSpec;
