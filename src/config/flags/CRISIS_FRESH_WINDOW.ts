import type { FlagSpec } from '../flag-spec.js';

// off | on: the crisis classifier reads the latest caller line with the last 6 caller lines (5 when off, never Ferni's) and a state object for the call: whether risk was noted, the turn of the last crisis reply, the turn, and the call's length in buckets. The state is computed once per caller line, so the reply gate and the turn pipeline still share one read (services/safety/crisis-read-state.ts). Off sends the classifier exactly what it sent before. Before any flip, the flag-on crisis-eval suite runs (counts only).
export const CRISIS_FRESH_WINDOW = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-31',
  issue: 'https://github.com/ferni-ai/voiceai/issues/4662',
  context:
    'flag-on crisis-eval suite (counts only) against flag off before any flip; dev nights: crisis reads late in long calls',
} as const satisfies FlagSpec;
