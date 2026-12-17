import type { FlagSpec } from '../flag-spec.js';

// on: routes outbound tool confirmations, ActionEngine confirmations, trust-level permission checks,
// page approvals, and errand side-effect dispatches through UnifiedActionGate (services/actions/).
// Off: preserves existing confirmation paths byte-identically.
export const UNIFIED_ACTION_GATE = {
  default: 'off',
  owner: 'platform',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: 'https://github.com/ferni-ai/voiceai/issues/1212',
  context:
    'Wave 10 PR 10.1: enable in dev once ActionGate adapter parity and send-bypass ratchet soak green; promote or delete by expiry.',
} as const satisfies FlagSpec;
