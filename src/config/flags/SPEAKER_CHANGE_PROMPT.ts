import type { FlagSpec } from '../flag-spec.js';

// On: publishes `speaker_changed` prompts to the web UI when the speaker-change detector fires. Off: keeps detection silent for single-user calls while Household/Voice ID remain hidden.
export const SPEAKER_CHANGE_PROMPT = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-06-01',
  issue: '#5487',
  context:
    'Wave 1A: Gates live client-facing "Someone new?" speaker-change popups off by default until multi-speaker household voiceprint enrollment is wired end-to-end.',
} as const satisfies FlagSpec;
