import type { FlagSpec } from '../flag-spec.js';

// off | shadow | on: with NAMED_TUNE, a caller who has named Ferni's tune hears it once more as he signs off: after both goodbyes, when the farewell watcher ends the call, the tune plays before the app gets conversation_end and plays its own goodbye sound. Never on a grave call, after "stop whistling", or over another clip; at most 4 s is waited for. Shadow logs SIGN_OFF_TUNE when it would play and plays nothing. Read in agents/integrations/sign-off-tune.ts.
export const SIGN_OFF_TUNE = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-26',
  issue: '#6317',
} as const satisfies FlagSpec;
