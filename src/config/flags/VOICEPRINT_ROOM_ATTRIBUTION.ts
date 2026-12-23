import type { FlagSpec } from '../flag-spec.js';

// on: Single-mic multi-speaker ECAPA-TDNN voiceprint attribution into live LLM turns, owner-only confirmation lock on non-owner voices, and in-call household voiceprint enrollment. Read in agents/multi-agent/room-voiceprint-tracker.ts.
export const VOICEPRINT_ROOM_ATTRIBUTION = {
  default: 'off',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;
