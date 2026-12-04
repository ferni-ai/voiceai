import type { FlagSpec } from '../flag-spec.js';

// on (with FERNI_SELF_RECALL): a caller asking Ferni about his own past in words that name no topic ("what were you into last time", "did you ever finish it") gets the newest things he told them, to answer only from, or a note that he told them nothing, so he says he doesn't remember instead of making one up. The past word and the question to him must share a sentence. Read in memory-recall-hook.ts, used by self-recall.ts selfRecallNote. off = unchanged (#4415).
export const SELF_RECALL_UNNAMED = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-02-25',
  issue: '#4415',
} as const satisfies FlagSpec;
