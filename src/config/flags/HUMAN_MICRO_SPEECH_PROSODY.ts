import type { FlagSpec } from '../flag-spec.js';

// on: Persona-grounded micro-speech calibration targeting natural 12-24 word p50 volleys, authentic Sonic-3 amusement/laughter cues on playful moments, and organic conversational phrasing without robotic tics. Read in agents/multi-agent/human-micro-speech.ts.
export const HUMAN_MICRO_SPEECH_PROSODY = {
  default: 'off',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;
