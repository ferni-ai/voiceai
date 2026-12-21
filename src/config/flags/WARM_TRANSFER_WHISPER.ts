import type { FlagSpec } from '../flag-spec.js';

// on: Live warm-transfer bridging into active rep calls plus owner-only private coaching whispers excluded from external SIP participants. Read in agents/multi-agent/warm-transfer-whisper.ts.
export const WARM_TRANSFER_WHISPER = {
  default: 'off',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;
