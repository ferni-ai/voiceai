import type { FlagSpec } from '../flag-spec.js';

// on (with OUTREACH_SERVER_CONFIRM): when the model calls a gated call or text tool again for the action already read back, the owner's answer since that read-back is judged first (Ferni's turns classified, the consent judge read), never thrown away. A yes places it once, if the call asks for the same thing: the same tool with the same arguments or the same read-back, or a sibling for the same person. An unclear answer gets one short question instead of the full read-back, and a second one cancels; a no cancels with an honest line; the same action is read back at most twice per request (consent-loop.ts, as the gate does with OUTREACH_SERVER_CONFIRM off). Off: the call restarts the answer window and asks for the full read-back again, the loop prod showed on 12-01, 12-23, 12-24 and 12-26 (a yes, then "kept the stored read-back", no call). Plan: docs/plans/2026-12-24-outreach-frontier.md, slice 1.
export const CONFIRM_KEEP_ANSWER = {
  default: 'off',
  owner: 'outreach',
  kind: 'experiment',
  expires: '2027-03-31',
  context:
    'Keep until a dev or cohort call shows a yes followed by a re-invoke placing the call once, with no extra read-back; then default on and delete.',
} as const satisfies FlagSpec;
