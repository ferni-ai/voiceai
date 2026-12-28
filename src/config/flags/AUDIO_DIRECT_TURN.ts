import type { FlagSpec } from '../flag-spec.js';

// on: attaches a bounded 16 kHz WAV clip of the caller's trailing turn to Gemini Flash on high-affect or voice-mismatch turns so the LLM hears tone/sarcasm directly. Read in agents/multi-agent/audio-direct-turn.ts.
export const AUDIO_DIRECT_TURN = {
  default: 'off',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;
