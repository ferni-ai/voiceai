import type { FlagSpec } from '../flag-spec.js';

/**
 * Roundtable chemistry: when the person names nobody, the roundtable's pick of who
 * answers leans toward the persona whose strengths fit what they said (worry toward
 * Maya and Ferni, plans and numbers toward Alex and Nayan). Off by default until
 * verified on dev (#6095).
 */
export const ROUNDTABLE_SOCIAL_CHEMISTRY = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-22',
  issue: '#6095',
} as const satisfies FlagSpec;
