import type { FlagSpec } from '../flag-spec.js';

// on: outreach messages pass through outreach-voice-compiler.ts for persona voice loading,
// emoji and forbidden-phrase hygiene, channel length limits, and recent-5 phrasing variation.
// Off: existing runtime strings go out unchanged.
export const OUTREACH_VOICE_COMPILER = {
  default: 'off',
  owner: 'outreach',
  kind: 'kill-switch',
} as const satisfies FlagSpec;
