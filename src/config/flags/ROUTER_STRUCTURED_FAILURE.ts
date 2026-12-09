import type { FlagSpec } from '../flag-spec.js';

// on: a tool the semantic router runs that returns { success: false, error } is a failure said in its own words (ftisOutcome), not String(result) ("[object Object]") counted as done. Tools whose results are never changed (tools/registry/result-errors.ts) keep main's path. Off: as on main.
export const ROUTER_STRUCTURED_FAILURE = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-07',
  issue: 'https://github.com/ferni-ai/voiceai/issues/4812',
  context:
    'Turn on in dev; promote after a dev night where a routed tool failure is never spoken as "[object Object]" and no exempt tool result changed.',
} as const satisfies FlagSpec;
