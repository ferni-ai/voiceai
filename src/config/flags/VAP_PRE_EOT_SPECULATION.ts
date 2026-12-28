import type { FlagSpec } from '../flag-spec.js';

// on: Enables 50 Hz VAP pre-EOT speculative floor tightening (100 ms minDelay + 0 ms PAUSE_HOLD release when pShift >= 0.65 on non-setup turns) and acoustic backchannel valley gating so backchannels never step on active speech. Read in agents/multi-agent/vap-pre-eot-speculator.ts.
export const VAP_PRE_EOT_SPECULATION = {
  default: 'off',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;
