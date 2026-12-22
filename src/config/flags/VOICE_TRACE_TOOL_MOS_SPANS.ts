import type { FlagSpec } from '../flag-spec.js';

// on: enriches VOICE_DISTRIBUTED_TRACING turn spans with tool_exec child spans (error-flagged
// on tool failures) and zero-PII perceptual MOS, RTT, packet-loss, and KV-cache-hit attributes.
// off: byte-identical voice trace spans and zero WebRTC summary lookups during span stitching.
export const VOICE_TRACE_TOOL_MOS_SPANS = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-31',
  issue: '#5999',
  context:
    'Frontier OTel tracing: adds tool_exec child spans plus perceptual MOS and KV-cache-hit correlation attributes to voice traces.',
} as const satisfies FlagSpec;
