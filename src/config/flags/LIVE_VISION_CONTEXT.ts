import type { FlagSpec } from '../flag-spec.js';

// on: Subscribe to live owner camera/screen frames during a call and attach fresh visual frames into multimodal ChatContext on visual intent or explicit share. Read in agents/multi-agent/live-vision-context.ts.
export const LIVE_VISION_CONTEXT = {
  default: 'off',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;
