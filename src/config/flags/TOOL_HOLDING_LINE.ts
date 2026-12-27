import type { FlagSpec } from '../flag-spec.js';

// on (with TOOL_ACK_CLIP on): a tool the caller asked for that TOOL_ACK_CLIP's lists leave silent gets a holding line in the persona's voice as it starts ("Hang on, one sec.", "Give me a second."), only when this worker has measured that tool running slow (median of its last runs at or over 600 ms); fast and never-timed tools stay silent (integrations/tool-holding-line.ts). Off: as on main.
export const TOOL_HOLDING_LINE = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-19',
  issue: '#5571',
  context:
    'A/B on dev with TOOL_ACK_CLIP on: keep if TURN_RECEIPT audio.firstAnyAudioMs on uncovered tool turns drops with no rise in answerAudioMs; else delete.',
} as const satisfies FlagSpec;
