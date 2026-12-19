import type { FlagSpec } from '../flag-spec.js';

// on: Real-time mid-call LiveKit data-channel listener + serialized voice alerts + ChatContext fallback so outreach, background tasks, and inbound SMS replies report live while talking to Ferni. Read in agents/multi-agent/live-assistant-updates.ts.
export const LIVE_ASSISTANT_UPDATES = {
  default: 'off',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;
