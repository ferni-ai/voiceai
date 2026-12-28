import type { FlagSpec } from '../flag-spec.js';

export const CALL_SUMMARY_FALLBACK_CLEAN = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-31',
  issue: '#6017',
  context:
    'The no-LLM call summary quotes no questions, sign-offs, lines to Ferni or hesitations (services/memory/call-summary-fallback.ts).',
} as const satisfies FlagSpec;
