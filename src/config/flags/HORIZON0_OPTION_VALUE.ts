import type { FlagSpec } from '../flag-spec.js';

// On: enriches the decisions domain assessRisk tool with analytical Gaussian real-options reversibility guidance when quantitative optionValue inputs are supplied. Off: byte-identical assessRisk output.
export const HORIZON0_OPTION_VALUE = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-06-01',
  issue: '#5487',
  context:
    'Horizon-Zero H4: Analytical Gaussian real-options and value-of-information evaluator wired into the live decisions domain assessRisk tool to distinguish one-way vs two-way doors.',
} as const satisfies FlagSpec;
