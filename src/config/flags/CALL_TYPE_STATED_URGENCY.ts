import type { FlagSpec } from '../flag-spec.js';

// on: an on-behalf call's type and script come from one classifier (telephony/call-type.ts classifyCall), so the opener, the compliance text, HIPAA and the script always agree. Urgency is what the model states (callOnBehalf's `urgent`); a caller that can't state it (the backgroundCall executor, text chat) gets a whole-word read of the purpose that skips negated words, so "her car broke down, it's urgent" is an emergency and "tell mom it's not urgent" stays a warm personal call. The relationship is matched by whole word ("son" is not inside "person"), and a "family doctor" is a healthcare call with its HIPAA handling, urgent or not. Off: the purpose's "urgent"/"emergency" substrings make an emergency call and the two substring lists decide, as before.
export const CALL_TYPE_STATED_URGENCY = {
  default: 'off',
  owner: 'tools',
  kind: 'experiment',
  expires: '2027-02-27',
  issue: '#4472',
} as const satisfies FlagSpec;
