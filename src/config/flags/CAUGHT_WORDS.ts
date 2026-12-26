import type { FlagSpec } from '../flag-spec.js';

// off | shadow | on: Ferni borrows back one of the caller's colourful words from earlier in the call ("bonkers", "a whole saga"), the way friends catch each other's phrases. One reply's turn reminder invites it, only on a light turn, from his fourth reply, at most twice a call and never once he has used one; never with crisis guidance. Shadow logs CAUGHT_WORDS and adds nothing. Read in agents/personas/caught-words.ts through friendNotes (friend-tease.ts).
export const CAUGHT_WORDS = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-26',
  issue: '#6317',
} as const satisfies FlagSpec;
