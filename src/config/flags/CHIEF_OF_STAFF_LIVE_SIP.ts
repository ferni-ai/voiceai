import type { FlagSpec } from '../flag-spec.js';

// on: Wires Chief-of-Staff runCallSwarm and warmTransferOwner to real gated LiveKit SIP dialing (dialGatedSipParticipant) and live room transfer/bridging (RoomServiceClient) instead of dry-run stubs. Read in agents/multi-agent/chief-of-staff-sip-bridge.ts.
export const CHIEF_OF_STAFF_LIVE_SIP = {
  default: 'off',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;
