import type { FlagSpec } from '../flag-spec.js';

export const DURABLE_WORKFLOW_RUNNER = {
  default: 'off',
  owner: 'platform',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#5189',
  context:
    'Enables checkpointed durable multi-step workflow execution with idempotency, retry backoff, compensation rollback, and typed MCP JSON-Schema contracts.',
} as const satisfies FlagSpec;
