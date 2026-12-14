import type { FlagSpec } from '../flag-spec.js';

// on: emits zero-PII rubric scores from sampled EvalOps production turns to BigQuery
// ferni_events.eval_results via bq-events.ts for continuous deploy gating and regression tracking.
// Off: preserves existing EvalOps in-memory behavior with zero BigQuery writes.
export const PROD_EVAL_BQ_EMIT = {
  default: 'off',
  owner: 'platform',
  kind: 'experiment',
  expires: '2027-03-15',
  issue: 'https://github.com/ferni-ai/voiceai/issues/5189',
  context:
    'Wave 3 SOTA prod eval flywheel: enable in dev once eval_results ingestion and regression gates soak green.',
} as const satisfies FlagSpec;
