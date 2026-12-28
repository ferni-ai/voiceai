import type { FlagSpec } from '../flag-spec.js';

// on: getCalendarToday treats event titles and locations as untrusted data, passing each through the title guard (tools/domains/calendar/title-guard): orders and phone numbers dropped, "An event" for an emptied title, an emptied location left out, and locations over 80 characters are cut, the same cap as titles. Read in tools/domains/calendar/smart-calendar-crud-handlers.ts; off = titles and locations quoted as stored.
// The guard is registered by src/agents/gce/job-executor.ts. Not covered: src/services/tool-service/server.ts and apps/cli/src/commands/tools/tools.ts (flag on there gives "An event" for every title and no locations), and chat, whose src/agents/shared/tool-executors/calendar-executor.ts formats titles itself, and src/services/calendar/ferni-list.ts (describeFerniList, all callers), which quotes titles as stored.
// Tracked under #4347 for now (the same cause: invite text written by other people); give it its own issue before #4347 closes.
export const CALENDAR_TITLE_GUARD = {
  default: 'off',
  owner: 'tools',
  kind: 'experiment',
  expires: '2027-06-17',
  issue: '#4347',
  context:
    'Calendar read results quote event titles and locations anyone can write in an invite; stays off until reviewed.',
} as const satisfies FlagSpec;
