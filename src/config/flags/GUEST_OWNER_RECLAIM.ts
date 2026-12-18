import type { FlagSpec } from '../flag-spec.js';

// on | off (kill switch, 2026-12-13): with NAME_GUEST_NAMES_OWNER on, (1) a third-person mention of the account holder inside words the caller is dictating for someone else ("tell her Sam says hi", "text Mia that Sam will be late", "love, Sam") is not a guest cue (utils/guest-names-owner.ts); (2) a send refused because a guest may be on the line tells Ferni to ask whether it is the owner, and on a signed-in app session (never a phone call or a call Ferni placed) the owner's plain yes within a minute clears the guest for the call (agents/personas/room-guests.ts, agents/multi-agent/not-owner-reason.ts appSessionProvenOwner); (3) that refusal names the reason, never a bare "can't" (outreach/not-owner-reply.ts). A new guest cue after a clear puts the guest back. Off: all three as before.
export const GUEST_OWNER_RECLAIM = {
  default: 'on',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;
