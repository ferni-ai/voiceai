import type { FlagSpec } from '../flag-spec.js';

// on: a quiet goodbye (no pattern, a plain sign-off, a quiet call before it) skips the crisis classifier's plain backstop read, so the everyday rules' read stands (services/safety/crisis-easing-rules.ts). Farewells and goodbyes after any risk word keep both reads.
export const CRISIS_SIGNOFF_PLAIN = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-05',
  issue: '#4717',
  context:
    'Safety: expiry only warns, never turns it off. Decide permanent (on) or delete after the crisis eval and a dev nightly.',
} as const satisfies FlagSpec;
