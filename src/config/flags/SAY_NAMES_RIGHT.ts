import type { FlagSpec } from '../flag-spec.js';

// On: the owner can teach Ferni how they say a name of someone in their life (rememberHowToSayName, agents/multi-agent/name-sound-tool.ts), saved after a yes to a read-back, never with a guest on the call; plan docs/plans/2026-12-29-say-names-right.md. Off: no tool, nothing saved.
export const SAY_NAMES_RIGHT = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-29',
  issue: '#6521',
} as const satisfies FlagSpec;
