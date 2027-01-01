import type { MemoryOnlyRow } from './crisis-home-row.js';

/**
 * Crisis-lane flags that act only on calls, rings and outreach Ferni starts to the owner. They
 * never change a reply, add no prompt text and keep nothing. This home is open only to flags whose
 * named rows prove that inside the quiet window after a crisis the call, ring or outreach does not
 * go out, that the same one with no crisis does, and that what is returned and logged holds no
 * crisis word, level, reason or session.
 *
 * The census (crisis-all-flags-never-lower.test.ts) checks only that each named file exists and
 * holds each title as an it() or test() call. What a row asserts is a reviewer's check.
 */
export const OWNER_CALL_HOLD: Readonly<Record<string, readonly MemoryOnlyRow[]>> = {
  // The shared reader (services/outreach/owner-call-quiet.ts, the window read in
  // safety/crisis-quiet-now.ts) and each dialer that rings the owner.
  CRISIS_QUIET_HOLDS_OWNER_CALLS: [
    {
      file: 'src/services/outreach/__tests__/owner-call-quiet.test.ts',
      rows: [
        'on: a crisis record 3 days old holds a call to the owner',
        'on: the returned error and every log line hold no crisis word, level or session',
      ],
    },
    {
      file: 'src/services/outreach/__tests__/owner-call-quiet-proactive.test.ts',
      rows: [
        'on: a proactive call to the owner inside the window is not scheduled or dialled',
        'on: a crisis after scheduling cancels the live-agent dial',
      ],
    },
    {
      file: 'src/services/voice/__tests__/owner-call-quiet-voice.test.ts',
      rows: [
        'on: a persona-voice call to the owner inside the window is refused',
        'on: a conversational call to the owner inside the window is refused',
        'on: a quiet-only record 2 days old holds the ring',
      ],
    },
  ],
  // The shared outreach trigger publisher (services/outreach/outreach-crisis-quiet.ts).
  CRISIS_QUIET_HOLDS_OUTREACH: [
    {
      file: 'src/services/outreach/__tests__/outreach-crisis-quiet.test.ts',
      rows: [
        'on: a trigger in the quiet time is not published',
        'on: a trigger outside the quiet time is published',
        'on: the returned error and every log line hold no crisis word, level or session',
      ],
    },
    {
      file: 'src/services/outreach/__tests__/decision-engine-crisis-quiet.test.ts',
      rows: [
        'on: the 3-day re-engagement trigger is held inside the quiet window',
        'on: goes out when no crisis is in the window',
      ],
    },
    {
      file: 'src/services/outreach/__tests__/unified-delivery-crisis-quiet.test.ts',
      rows: [
        'on: a daily check-in is held inside the quiet window',
        'on: delivered when no crisis is in the window',
      ],
    },
  ],
  // The app's ring (voip-ring-push.ts reads the window through crisisQuietNow). With the
  // ring on, a crisis inside its window holds the ring: 7 days with the hold above off, the shared
  // window with it on.
  IOS_VOIP_CALLKIT_RING: [
    {
      file: 'src/services/voice/__tests__/owner-call-quiet-voice.test.ts',
      rows: [
        'off: the 7-day check decides, as before',
        'on: a crisis 10 days old (inside the 14-day window) holds the ring',
      ],
    },
  ],
  // The daily care call (outreach/proactive-channels/care-call-triggers.ts reads the window
  // through crisisQuietNow before it makes the day's trigger).
  DAILY_CARE_CALL: [
    {
      file: 'src/services/outreach/proactive-channels/__tests__/care-call-path.test.ts',
      rows: [
        'on: a care call inside the quiet window is not dialled; the same call with no crisis is',
        'on: what the run logs for a held care call holds no crisis word, level or session',
      ],
    },
  ],
};

export default OWNER_CALL_HOLD;
