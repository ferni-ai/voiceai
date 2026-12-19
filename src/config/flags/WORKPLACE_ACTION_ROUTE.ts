import type { FlagSpec } from '../flag-spec.js';

// on: serves POST /api/ambient-mode/workplace/action (Slack message, GitHub issue or Linear issue, each only with the owner's approval for that exact action). Read in servers/api/routes/ambient-surfaces.ts; off = route not served.
export const WORKPLACE_ACTION_ROUTE = {
  default: 'off',
  owner: 'tools',
  kind: 'experiment',
  expires: '2027-03-17',
  issue: '#5452',
  context:
    'Workplace connector write route; stays off until the connectors are reviewed for launch.',
} as const satisfies FlagSpec;
