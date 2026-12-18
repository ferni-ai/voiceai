import type { FlagSpec } from '../flag-spec.js';

// on: routes ferni_events batches through BigQuery Storage Write API (_default stream)
// with chunking, retry, and automatic fallback to tabledata.insertAll.
// off: uses legacy tabledata.insertAll byte-identically.
export const BQ_STORAGE_WRITE_API = {
  default: 'off',
  owner: 'platform',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: 'https://github.com/ferni-ai/voiceai/issues/5189',
  context:
    'Wave 3 SOTA telemetry: migrate BigQuery streaming ingestion from legacy insertAll to Storage Write API.',
} as const satisfies FlagSpec;
