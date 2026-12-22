import type { FlagSpec } from '../flag-spec.js';

// on (with COHORT_ROLLOUT_ENGINE): automatically advance or roll back active canary rollout rings based on live BigQuery eval drift and WebRTC MOS health (services/platform/canary-graduation-controller.ts)
export const AUTO_CANARY_GRADUATION = {
  default: 'off',
  owner: 'platform',
  kind: 'experiment',
  expires: '2027-03-31',
  issue: '#5999',
} as const satisfies FlagSpec;
