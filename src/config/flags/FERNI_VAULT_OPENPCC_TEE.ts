import type { FlagSpec } from '../flag-spec.js';

// on: routes sensitive ontology consolidation, Nightly Dreaming, and health/money/private_sensitive
// System-2 workloads to attested GCP A3 TDX + H100 Confidential Computing TEEs (fail-closed).
// Off: preserves existing workload routing byte-identically.
export const FERNI_VAULT_OPENPCC_TEE = {
  default: 'off',
  owner: 'platform',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: 'https://github.com/ferni-ai/voiceai/issues/1212',
  context:
    'Wave 12 PR 12.3: enable owner-first once OpenPcc attestation receipts and fail-closed refusal soak green; promote or delete by expiry.',
} as const satisfies FlagSpec;
