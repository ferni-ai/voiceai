import type { FlagSpec } from '../flag-spec.js';

// on: routes workflow execution, errand checkpoints, appointments, and projects through
// Firestore-backed durable stores and Cloud-Tasks wakeup scheduling (src/execution/,
// services/stores/{appointments-store,projects-store}.ts).
// Off: preserves existing in-memory Map paths byte-identically.
export const DURABLE_WORKFLOW_ENGINE = {
  default: 'off',
  owner: 'platform',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: 'https://github.com/ferni-ai/voiceai/issues/2778',
  context:
    'Wave 10 PR 10.2: durable Firestore-backed workflow runner, appointments store, and projects store; promote or delete by expiry.',
} as const satisfies FlagSpec;
