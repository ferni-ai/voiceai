import type { FlagSpec } from '../flag-spec.js';

// on (with REDIS_URL): replicate zero-PII WebRTC audio quality samples across Cloud Run replicas via Redis Pub/Sub (services/analytics/webrtc-quality-sync.ts)
export const WEBRTC_QUALITY_REDIS_SYNC = {
  default: 'off',
  owner: 'platform',
  kind: 'experiment',
  expires: '2027-03-31',
  issue: '#5999',
} as const satisfies FlagSpec;
