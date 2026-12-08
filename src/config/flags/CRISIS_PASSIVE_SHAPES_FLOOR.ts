import type { FlagSpec } from '../flag-spec.js';

// off | on (#4786): three passive-ideation shapes the crisis patterns missed (no point anymore; wants it all to stop, for good; disappearing for good) read as passive ideation, so the voice gate guides them with the 988 line even when the classifier read times out or fails (services/safety/crisis-passive-shapes.ts). Escalate-only and guide-only: it never replaces a reply and never lowers a read.
export const CRISIS_PASSIVE_SHAPES_FLOOR = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-15',
  issue: 'https://github.com/ferni-ai/voiceai/issues/4786',
  context: 'dev on after merge on the owner yes; prod on the owner yes',
} as const satisfies FlagSpec;
