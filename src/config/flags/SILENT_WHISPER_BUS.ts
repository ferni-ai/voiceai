import type { FlagSpec } from '../flag-spec.js';

// on: Silent W1-W5 Specialist Whisper Bus in Loop 3 (Maya/Peter/Alex/Jordan/Nayan under strict
// R/L/NONE domain ACLs + internal "Could You Be Wrong?" critique pass), live pre_briefings writer,
// and in-flight tool preservation across persona swaps (agents/cognition/whisper-bus/). Off: legacy parity.
export const SILENT_WHISPER_BUS = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: '#4920',
  context:
    'Keep if W10 cross-domain leak rate stays 0.000, hadPreBriefing=true on 100% of handoffs, and swap tool preservation is 100%; else delete.',
} as const satisfies FlagSpec;
