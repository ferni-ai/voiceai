import type { FlagSpec } from '../flag-spec.js';

export const FACT_STAND_IN_SUBJECTS = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-31',
  issue: '#6017',
  context:
    'Extracted facts whose subject is a pronoun or placeholder ("They", "unnamed entities") are not stored (memory/domain/person-name.ts isStandInSubject).',
} as const satisfies FlagSpec;
