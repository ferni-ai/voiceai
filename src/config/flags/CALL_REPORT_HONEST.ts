import type { FlagSpec } from '../flag-spec.js';

// on: the report of a call Ferni made for the owner says what happened once, in the model's own friend-voice summary, never a "Great news from Linda!" / "Just talked to Linda!" chosen by sentiment; what she asked to pass on is told once (`message`, quoted in the details), not again in the outcome or the action items (the details keep the long summary, as before), and the email says the outcome, never a regex rewrite of the purpose. The model's reply is checked with zod (call-report-honest.ts): a missing or wrong field, or a reply that isn't JSON, is no analysis, so the lifecycle says it couldn't put a summary together (summaryUnavailable) instead of claiming success, and the no-model fallback says the goal was not met. Off: the reply is cast unchecked, the sentiment template and its repeats go out, the email rewrites the purpose, and the fallback says "Spoke with Linda about <purpose>" as achieved, as before.
export const CALL_REPORT_HONEST = {
  default: 'off',
  owner: 'outreach',
  kind: 'experiment',
  expires: '2027-02-28',
  issue: 'https://github.com/ferni-ai/voiceai/issues/4473',
  context:
    'dev on, then an answered call reports one plain summary and a failed model read says there is no summary; then prod on the owner yes and delete the flag.',
} as const satisfies FlagSpec;
