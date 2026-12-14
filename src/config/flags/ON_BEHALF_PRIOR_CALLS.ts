import type { FlagSpec } from '../flag-spec.js';

// On: before a call placed for the user (callOnBehalf) is dispatched, the server reads the user's own results for the last one or two calls to the same number (services/outreach/prior-calls.ts, through call-recall.ts: same records, same phone match, nothing past its expiry) and signs a compact `lastCalls` with the rest of the dispatch: when each call was, how it ended (answered, voicemail, no answer), whether a voicemail was left, and what the user asked Ferni to pass on or ask. Never anything the person called said, and no contact notes (owner, 2026-11-29). The agent reads it from the signed dispatch only (agents/voice-agent-entry/on-behalf-signed-context.ts) and the prompt gives it as something to mention lightly ("I tried you Tuesday too"), replacing the GROUNDED_CLAIMS "don't have it in front of you" line only when there is an earlier call. Off: the dispatch and prompt are main's.
export const ON_BEHALF_PRIOR_CALLS = {
  default: 'off',
  owner: 'outreach',
  kind: 'experiment',
  expires: '2027-02-26',
  issue: '#4469',
  context:
    'Keep if a call to someone Ferni already tried (voicemail, no answer) opens like a person would ("I tried you Tuesday too") and no callee words ever reach the next call; dev on, listen to a voicemail-then-retry call, then prod on the owner yes and delete the flag.',
} as const satisfies FlagSpec;
