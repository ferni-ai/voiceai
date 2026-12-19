import type { FlagSpec } from '../flag-spec.js';

// on: Upgrades AUDIO_DIRECT_TURN with a real-time Rust acoustic prosody subtext profile (F0 slope, creak, speech rate, energy, scene events, incongruence read) attached directly to the LLM turn. Read in agents/multi-agent/audio-prosody-subtext.ts.
export const AUDIO_DIRECT_PROSODY_VECTOR = {
  default: 'off',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;
