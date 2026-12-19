import type { FlagSpec } from '../flag-spec.js';

// on: Live SIP DTMF keypad navigation (pressPhoneKey) + quiet sit-on-hold detection with instant live human-rep pickup alerts. Read in agents/multi-agent/ivr-hold-assistant.ts.
export const IVR_HOLD_ASSISTANT = {
  default: 'off',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;
