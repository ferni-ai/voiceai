import type { FlagSpec } from '../flag-spec.js';

// on: getCalendarToday treats event titles as untrusted data, passing each through the title guard (tools/domains/calendar/title-guard): orders and phone numbers dropped, "An event" when nothing is left. Read in tools/domains/calendar/smart-calendar-crud-handlers.ts; off = titles quoted as stored.
// The guard is registered by the agent's job executor. Not covered: the standalone tool service and the CLI tool runner (flag on there gives "An event" for every title).
export const CALENDAR_TITLE_GUARD = {
  default: 'off',
  owner: 'tools',
  kind: 'experiment',
  expires: '2027-06-17',
  issue: 'TBD',
  context:
    'Calendar read results quote event titles anyone can write in an invite; stays off until reviewed.',
} as const satisfies FlagSpec;
