/**
 * REMINDER_ASK_FOR_TIME (#3958): the time gate's spoken forms, the forms it never invents a time
 * from, and the half-of-day rule. The setReminder paths are in reminder-ask-for-time.test.ts.
 */
import { describe, expect, it } from 'vitest';

import { ASK_WHICH_HALF, holdUnsaidReminderTime } from '../reminder-time-heard.js';

/** A live call whose chat history holds the caller's words. */
const callWith = (caller: string) => ({
  session: { history: { items: [{ type: 'message', role: 'user', textContent: caller }] } },
});

/** The gate's answer to the model's `when` after the caller's words, with the flag on. */
const gateOn = (when: string, caller: string) =>
  holdUnsaidReminderTime(when, callWith(caller), {
    REMINDER_TIME_FROM_CALLER: 'on',
    REMINDER_ASK_FOR_TIME: 'on',
  });
const saidOn = (when: string, caller: string) => gateOn(when, caller) === null;

describe('REMINDER_ASK_FOR_TIME time gate', () => {
  it.each([
    ['5:30 PM', 'half past five'],
    ['5:45 PM', 'quarter to six'],
    ['9:15 pm', 'quarter past nine'],
    ['12:45 PM', 'quarter to one'],
    ['the 5th', 'on the fifth'],
    ['December 3rd at 2pm', 'december third at two'],
    ['20 minutes from now', 'in 20 minutes'],
    ['in 2 hours', 'two hours from now'],
    ['5 PM', 'at five'],
    ['17:00', '5 pm'],
    ['2026-10-20T17:00:00', 'at five'],
    ['17:45', 'quarter to six'],
    ['the 25th', 'on the twenty fifth'],
    ['December 23rd at 2pm', 'december twenty-third at two'],
    ['5:30 PM', 'five thirty'],
    ['5 PM', 'at 5:00'],
  ])('spoken: "%s" was said as "%s"', (when, caller) => {
    expect(saidOn(when, caller)).toBe(true);
  });

  it.each([
    ['tomorrow at 9am', 'tomorrow morning'],
    ['5 PM', 'on the fifth'],
    ['5:30', 'at five'],
    ['5:45', 'quarter past five'],
    ['the 5th', 'at five'],
    ['7 AM tomorrow', 'at 7 in the morning'],
    // Verifier probes on the first cut: each rewrite left a bare number behind.
    ['5 PM', 'quarter to six'],
    ['2026-10-20T17:00:00', 'quarter to six'],
    ['4 PM', 'quarter to five'],
    ['the 5th', 'on the twenty fifth'],
    ['December 3rd at 2pm', 'december twenty third at two'],
    ['in 45 minutes', 'a few minutes, no, quarter to six'],
    ['in 15 minutes', 'give it a few minutes, quarter past nine'],
    // Let through with the flag off: a clock or day phrase no longer leaves a bare hour behind.
    ['9 PM', 'quarter past nine'],
    ['5 PM', 'half past five'],
    ['5 PM', 'the 5th'],
    // A spoken hour is 1 to 12: "half past 13" is no clock time.
    ['1:30 PM', 'half past 13'],
  ])('never invented: "%s" was not said as "%s"', (when, caller) => {
    expect(saidOn(when, caller)).toBe(false);
  });

  // Lane C review at 4a9397be: a bare clock time saved at 5:30 the next morning, where main asks.
  it.each([
    ['5:30', 'half past five'],
    ['5:45', 'quarter to six'],
    ['9:15', 'quarter past nine'],
    ['tomorrow at 5:45', 'tomorrow at quarter to six'],
    ['5:30', 'five thirty'],
    ['at 6', 'at six'],
    ['12:30', 'half past twelve'],
  ])('a clock time with no half of the day is not saved: "%s" after "%s"', (when, caller) => {
    expect(gateOn(when, caller)).toBe(ASK_WHICH_HALF);
  });

  it.each([
    ['5:30 PM', 'half past five'],
    ['5:30pm', 'half past five'],
    ['17:45', 'quarter to six'],
    ['5:30 in the morning', 'half past five in the morning'],
    ['tonight at 8', 'tonight at eight'],
    ['2026-10-20T17:00:00', 'at five'],
    ['2026-10-21T05:00:00', 'at five in the morning'],
  ])('a time that names its half passes: "%s" after "%s"', (when, caller) => {
    expect(gateOn(when, caller)).toBeNull();
  });
});
