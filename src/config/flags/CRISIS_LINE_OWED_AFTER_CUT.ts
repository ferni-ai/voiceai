import type { FlagSpec } from '../flag-spec.js';

// off | on: a crisis line the caller talked over is said on the next reply. When a crisis reply is cut before it names its line (988; 911 too on an imminent read; the for-them lines), the line is owed until a heard reply names it, and each reply the voice gate returns says what is still owed after it. Never holds the reply against the caller; only adds (services/safety/crisis-line-owed.ts).
export const CRISIS_LINE_OWED_AFTER_CUT = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-31',
  issue: 'https://github.com/ferni-ai/voiceai/issues/4009',
  context:
    'dev on first: CRISIS_LINE_OWED set and paid counts beside the spoken-line log on a talk-over batch; prod on the owner yes',
} as const satisfies FlagSpec;
