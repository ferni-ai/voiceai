import type { FlagSpec } from '../flag-spec.js';

// on: Allow up to 4 simultaneous SIP/web guests in a GROUP_CALL live conference mix (1 owner + Ferni + 4 guests = 6 participants). Read in agents/group-conversation/group-hearing.ts.
export const GROUP_CALL_MULTI_GUEST = {
  default: 'off',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;
