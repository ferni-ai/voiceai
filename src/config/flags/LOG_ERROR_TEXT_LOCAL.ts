import type { FlagSpec } from '../flag-spec.js';

// on, with LOG_ERROR_CLASS_ONLY on: a local run (LIVEKIT_URL naming a localhost host) logs an error's cut message again. Never on a deployed agent, nor when LIVEKIT_URL is unset, empty or unreadable (error-text.ts errorTextAllowed).
export const LOG_ERROR_TEXT_LOCAL = {
  default: 'off',
  owner: 'platform',
  kind: 'config',
} as const satisfies FlagSpec;
