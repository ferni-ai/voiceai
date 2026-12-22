import type { FlagSpec } from '../flag-spec.js';

// on: closes the loop from live WebRTC perceptual MOS / packet loss / RTT into mid-call voice
// pacing cues and Cartesia Speech Director speed modulation (agents/multi-agent/adaptive-mos-pacing.ts).
// off: zero room listeners, zero prompt cues, and identical TTS pacing.
export const ADAPTIVE_MOS_VOICE_PACING = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-31',
  issue: '#5999',
  context:
    'Frontier Pillar 2: hysteresis-debounced closed-loop WebRTC perceptual MOS adaptation for live voice pacing and TTS articulation speed.',
} as const satisfies FlagSpec;
