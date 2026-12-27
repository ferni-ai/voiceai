import type { FlagSpec } from '../flag-spec.js';

// on: activates the 5 cross-layer ontology compounding wires (affect->SpeechDirector,
// ego_v2->Deliberator/ContextPacket, Moment Radar->draft staging, Nightly Dream->style_profile,
// Source-Record Port sensor contracts). off = byte-identical baseline behavior.
export const ONTOLOGY_COMPOUNDING_WIRES = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-09',
  issue: '#1212',
  context: 'Phase 0 PR 0.3 five cross-layer ontology compounding wires',
} as const satisfies FlagSpec;
