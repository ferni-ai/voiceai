import type { FlagSpec } from '../flag-spec.js';

// on: turns that are not casual get a 2400-char injection budget (1500 off), and filterInjections logs kept/dropped category counts at debug. Read in intelligence/utils/injection-filter.ts.
export const CONTEXT_COMPILER_BUDGET = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#4639',
  context:
    'larger injection character budget for turns that are not casual, with a names-only debug log of kept and dropped categories',
} as const satisfies FlagSpec;
