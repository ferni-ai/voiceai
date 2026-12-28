import type { FlagSpec } from '../flag-spec.js';

// on: Rust sub-20ms breath-valley-locked backchannel arbiter firing strictly in 140-320 ms breath valleys with an 80 ms speech-resume abort guard to drive bcSteppedOnRate toward 0. Read in agents/multi-agent/breath-valley-backchannel.ts.
export const RUST_BREATH_VALLEY_BACKCHANNEL = {
  default: 'off',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;
