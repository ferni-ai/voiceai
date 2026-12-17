import type { FlagSpec } from '../flag-spec.js';

// on: enable zero-PII W3C traceparent context, VoiceSpanRecorder, and non-blocking OTLP Cloud Trace export (observability/tracing/)
export const VOICE_DISTRIBUTED_TRACING = {
  default: 'off',
  owner: 'platform',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: '#4915',
} as const satisfies FlagSpec;
