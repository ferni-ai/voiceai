import type { FlagSpec } from '../flag-spec.js';

// on: upgrades ContextPacket with exact turn-span provenance labels, MemSyco anti-sycophancy scope & Present-Beats-Memory rules, and strict exclusion of forgotten/retracted/quarantined-callee claims; off: byte-identical v1 packet.
export const CONTEXT_PACKET_V2 = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-09',
  issue: '#3682',
} as const satisfies FlagSpec;
