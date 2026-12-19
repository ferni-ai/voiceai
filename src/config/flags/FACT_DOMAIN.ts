import type { FlagSpec } from '../flag-spec.js';

// on: memory-writer stamps each new fact (v1 and v2) with its life domain from classifyFactDomain, failing closed to 'unclassified'; off: no domain field, byte-identical writes. Turn on only after the parsers that accept the field are deployed everywhere.
export const FACT_DOMAIN = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-17',
  issue: '#3682',
} as const satisfies FlagSpec;
