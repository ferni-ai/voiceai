import type { FlagSpec } from '../flag-spec.js';

// on: Rust VocalEntrainer, emotional arc, and longitudinal vocal read continuously modulate Cartesia Sonic speed/volume/emotion and 0-250ms reflex nonverbals. Read in speech/tts-gateway/expressive-prosody-controller.ts.
export const EXPRESSIVE_TTS_PROSODY = {
  default: 'off',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;
