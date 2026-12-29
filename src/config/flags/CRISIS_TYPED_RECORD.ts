import type { FlagSpec } from '../flag-spec.js';

/** A text or email that got the crisis reply keeps the wordless crisis record a call keeps (#6563). */
export const CRISIS_TYPED_RECORD = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-29',
  issue: '#6563',
} as const satisfies FlagSpec;
