import type { FlagSpec } from '../flag-spec.js';

// on: encodes 35-day daily wearable aggregates into deterministic SensorFM latent recovery, cardiovascular, sleep, and autonomic-load embeddings for Maya and coaching consumers (intelligence/wearables/sensor-fm-encoder.ts). Off: byte-identical to main.
export const SENSOR_FM_ENCODER = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-09',
  issue: 'https://github.com/ferni-ai/voiceai/issues/4922',
  context:
    'Wave 12 PR 12.2: keep after validating SensorFM latent coaching signal quality for Maya and Wave 11 coaching consumers; else delete.',
} as const satisfies FlagSpec;
