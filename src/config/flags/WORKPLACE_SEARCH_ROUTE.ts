import type { FlagSpec } from '../flag-spec.js';

// on: serves POST /api/ambient-mode/workplace/search (read-only Slack, Notion, Google Drive, Linear, Jira and GitHub search, results tagged untrusted). Read in servers/api/routes/ambient-surfaces.ts; off = route not served.
export const WORKPLACE_SEARCH_ROUTE = {
  default: 'off',
  owner: 'tools',
  kind: 'experiment',
  expires: '2027-03-17',
  issue: '#5452',
  context:
    'Workplace connector search route; stays off until the connectors are reviewed for launch.',
} as const satisfies FlagSpec;
