import type { FlagSpec } from '../flag-spec.js';

// Library only, not wired yet: turning this on changes nothing in a call. startVoicedPresence returns triggerReaction, recordLaughClip and consumePostLaughWarmth, but no production code calls them, and no caller passes postLaughWarmth to directSpeech. Wiring waits on signals that don't exist yet: a playfulness gate snapshot for the call (none is built, so every trigger is gated off), a relief-exhale detector (content-sigh) and a caller laugh duration (postLaughWarmth needs > 1 s). The library: gated VOICED_TAKES.surprised (bright pitch jump) and content-sigh (post-relief exhale) on DirectClipTrack, plus postLaughWarmth single-push smile continuity in reply-director.ts. Off: byte-identical baseline.
export const VOICED_REACTION_TRIGGERS = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: '#4562',
} as const satisfies FlagSpec;
