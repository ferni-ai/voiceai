import type { FlagSpec } from '../flag-spec.js';

/**
 * Multi-party room social awareness and organic inter-persona roundtable
 * chemistry: suppresses AI floor-claiming during human-to-human side exchanges
 * and scores role-complementary persona follow-ups over flat round-robin turns.
 * Off by default until verified on dev (#6095).
 */
export const ROUNDTABLE_SOCIAL_CHEMISTRY = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-22',
  issue: '#6095',
} as const satisfies FlagSpec;
