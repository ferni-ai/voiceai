import type { FlagSpec } from '../flag-spec.js';

// On: outreach analytics files each event under the day of the week and time slot in the person's own zone (their
// saved timezone, the one the quiet-hours check reads), so a message sent at 21:00 Monday in Los Angeles counts as
// Monday night, not Tuesday 05:00 UTC (#4716). With no saved zone it uses the server clock. Off: the server clock, as
// before, and the saved zone is never read.
export const OUTREACH_ANALYTICS_PERSON_ZONE = {
  default: 'off',
  owner: 'outreach',
  kind: 'experiment',
  expires: '2027-03-04',
  issue: 'https://github.com/ferni-ai/voiceai/issues/4716',
  context:
    'Flip on once a dev night shows outreach days and slots in the person zone, then delete the flag and the server-clock branch.',
} as const satisfies FlagSpec;
