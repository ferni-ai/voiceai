import type { FlagSpec } from '../flag-spec.js';

// slow write tools (Spotify playback, calendar create) run async: an ack returns the turn, duplicates are refused, the result is spoken when the caller is quiet
export const ASYNC_TOOLS = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-03',
  issue: '#4666',
} as const satisfies FlagSpec;
