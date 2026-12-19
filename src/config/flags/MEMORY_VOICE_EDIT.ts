import type { FlagSpec } from '../flag-spec.js';

// on: a spoken correction (updateMemory, with MEMORY_TOOLS_HONEST) is confirmed by reading the new detail back, and one that quotes no saved fact exactly hears the saved facts it most likely means (whole words shared), so Ferni asks which and retries with that line; nothing is changed until a fact is quoted exactly. Read in tools/domains/memory/voice-edit-reply.ts; off = updateMemory's replies exactly as before.
export const MEMORY_VOICE_EDIT = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-19',
  issue: '#5569',
} as const satisfies FlagSpec;
