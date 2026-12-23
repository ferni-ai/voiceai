import type { FlagSpec } from '../flag-spec.js';

// on: Proactive mid-call calendar whispers (~5 min before meetings start) via the serialized live assistant update bus, privacy-suppressed when guests are present. Read in agents/multi-agent/mid-call-whispers.ts.
export const MID_CALL_WHISPERS = {
  default: 'off',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;
