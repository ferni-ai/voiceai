import type { FlagSpec } from '../flag-spec.js';

// off | on (#4786): when the voice gate has no classifier verdict (the classifier off or in shadow, or its read timed out or failed), three passive-ideation shapes the crisis patterns missed (no point anymore; wants it all to stop, for good; disappearing for good) get the 988 guide (services/safety/crisis-passive-shapes.ts). Any classifier verdict, none included, is used as on main. Guide-only: it never replaces a reply and never lowers a read.
export const CRISIS_PASSIVE_SHAPES_FLOOR = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-15',
  issue: 'https://github.com/ferni-ai/voiceai/issues/4786',
  context: 'dev on after merge on the owner yes; prod on the owner yes',
} as const satisfies FlagSpec;
