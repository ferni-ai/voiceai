import type { FlagSpec } from '../flag-spec.js';

export const BITEMPORAL_MEMORY_ENGINE = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#5189',
  context:
    'Enables deterministic bi-temporal contradiction supersession and hybrid dense+BM25+temporal recall ranking in the unified memory ontology.',
} as const satisfies FlagSpec;
