import type { FlagSpec } from '../flag-spec.js';

// On: the package tools tell a delivery date, an ETA and an event's day in the caller's zone (runContextTimeZone),
// so a 02:00 UTC delivery reads as the evening before for a caller in New York (#4712). Off: the host's zone, as
// before (UTC on the servers).
export const PACKAGE_ETA_CALLER_ZONE = {
  default: 'off',
  owner: 'tools',
  kind: 'experiment',
  expires: '2027-03-04',
  issue: 'https://github.com/ferni-ai/voiceai/issues/4712',
  context:
    'Flip on once a dev night shows package dates in the caller zone, then delete the flag and the host-zone branch.',
} as const satisfies FlagSpec;
