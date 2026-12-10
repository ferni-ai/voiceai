import type { FlagSpec } from '../flag-spec.js';

// on: CHI 2026 AACT + Guided Reflection 5-minute Voice Decision Room gated strictly
// on low acoustic cognitive load, emitting structured hyperedge + 30/90d calibration
// prediction records. Off keeps behavior byte-identical.
export const VOICE_DECISION_ROOM_AACT = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: '#718',
  context: 'Wave 11 PR 11.2 CHI 2026 AACT + Guided Reflection Voice Decision Room',
} as const satisfies FlagSpec;
