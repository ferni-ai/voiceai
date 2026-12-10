import type { FlagSpec } from '../flag-spec.js';

// on: Automated MITI 4.2.1 fidelity grader enforces Complex Reflections >= 75%,
// Reflection-to-Question >= 2.2, and filters unsolicited advice / MI-non-adherent
// director guidance. Off keeps director prompts and filters byte-identical.
export const MITI_FIDELITY_GATE = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: '#718',
  context: 'Wave 11 PR 11.2 automated MITI 4.2.1 fidelity gate in director-directs',
} as const satisfies FlagSpec;
