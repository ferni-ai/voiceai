import type { FlagSpec } from '../flag-spec.js';

// off | on (#4846): lazily resolve member identity in agent-reply-recorder.ts when replies
// arrive (if userId was not yet resolved at registration) and track life-ledger flush in
// after-call-tasks so per-call job processes drain persona_told writes before exiting.
export const LIFE_LEDGER_DRAIN = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#4846',
  context:
    'Ensure persona_told self-recall facts are captured even when userId resolves after recorder registration and flushed before job-child exit.',
} as const satisfies FlagSpec;
