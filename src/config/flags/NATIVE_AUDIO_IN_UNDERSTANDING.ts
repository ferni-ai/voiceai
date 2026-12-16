import type { FlagSpec } from '../flag-spec.js';

// on: Attaches selective AEC-cleaned 16 kHz caller WAV clips directly as Gemini multimodal inlineData audio parts (audio-IN) while keeping 100% of Ferni's spoken output on Cartesia Sonic-3 + SSML (SSML-OUT). Read in agents/model-provider/native-audio-in.ts and agents/personas/caller-turn.ts.
export const NATIVE_AUDIO_IN_UNDERSTANDING = {
  default: 'off',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;
