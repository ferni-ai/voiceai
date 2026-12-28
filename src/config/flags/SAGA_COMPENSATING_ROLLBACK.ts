import type { FlagSpec } from '../flag-spec.js';

// on: enables Atomix/SagaLLM reverse-order compensating rollbacks ("Undo last action"),
// per-resource locking frontiers, and executable-contract verifyPostCondition() checks
// on mutating workflow steps (src/execution/).
// Off: preserves existing step execution paths byte-identically.
export const SAGA_COMPENSATING_ROLLBACK = {
  default: 'off',
  owner: 'platform',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: 'https://github.com/ferni-ai/voiceai/issues/2778',
  context:
    'Wave 10 PR 10.2: compensating rollback engine, per-resource locking frontiers, and read-after-write contract verification; promote or delete by expiry.',
} as const satisfies FlagSpec;
