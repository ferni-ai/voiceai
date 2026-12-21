import { describe, expect, it } from 'vitest';
import { localClockContext } from '../local-clock.js';
import { CLOCK_IS_NOT_A_PLACE, isValidTimeZone, partOfDay, timeContext } from '../time-context.js';

// 2026-09-30 23:40 UTC: 7:40 pm in New York, 5:40 pm in Denver.
const now = new Date('2026-09-30T23:40:00Z');

describe('time context', () => {
  it("states the caller's local time and part of the day, not the server's clock", () => {
    const ny = timeContext(now, 'America/New_York');
    expect(ny).toContain('7:40 PM: evening');
    expect(ny).toContain('keep it in step with this time of day');
    expect(ny).not.toContain('11:40');
    expect(timeContext(now, 'America/Denver')).toContain('5:40 PM: evening');
  });

  it('gives the local date, which can differ from UTC', () => {
    expect(timeContext(new Date('2026-10-01T02:00:00Z'), 'America/Los_Angeles')).toContain(
      'Wednesday, September 30, 2026, 7:00 PM'
    );
  });

  it("without a zone, never presents UTC as the caller's time", () => {
    const text = timeContext(now, undefined);
    expect(text).not.toMatch(/\d:\d\d [AP]M/);
    expect(text).toContain("You don't know the caller's local time");
    expect(timeContext(now, 'Mars/Olympus')).toContain("You don't know the caller's local time");
  });

  it('validates zones and names the part of the day', () => {
    expect(isValidTimeZone('Europe/London')).toBe(true);
    expect(isValidTimeZone('not a zone')).toBe(false);
    expect([5, 12, 17, 21, 2].map(partOfDay)).toEqual([
      'morning',
      'afternoon',
      'evening',
      'night',
      'night',
    ]);
  });
});

// Nightly 2026-11-28: the zone id in this line ("(Asia/Bangkok)") came back as "Afternoon in
// Bangkok, huh" after only "Hey Ferni". Both renderers: timeContext, and localClockContext
// (FERNI_LOCAL_CLOCK=on).
describe('the caller clock line names no place', () => {
  const renderers = { timeContext, localClockContext };
  const zones = [
    'Asia/Bangkok',
    'America/New_York',
    'Europe/London',
    'America/Argentina/Buenos_Aires',
    'Australia/Sydney',
    'America/Denver',
  ];

  it.each(zones)('%s: local time only, no zone id or place, and the no-place line', (zone) => {
    const places = zone.split('/').map((part) => part.replace(/_/g, ' ').toLowerCase());
    for (const [name, render] of Object.entries(renderers)) {
      const text = render(now, zone);
      expect(text, name).toMatch(/For the caller it's [^\n]*\d:\d\d [AP]M: /);
      for (const place of places)
        expect(text.toLowerCase(), `${name}: ${place}`).not.toContain(place);
      expect(text, name).toContain(CLOCK_IS_NOT_A_PLACE);
    }
  });

  it('keeps the local time and weekday right across a daylight-saving change', () => {
    const cases = [
      ['2026-10-31T16:00:00Z', 'America/New_York', 'Saturday', '12:00 PM'], // EDT, UTC-4
      ['2026-11-01T16:00:00Z', 'America/New_York', 'Sunday', '11:00 AM'], // EST, UTC-5
      ['2026-10-24T12:00:00Z', 'Europe/London', 'Saturday', '1:00 PM'], // BST, UTC+1
      ['2026-10-25T12:00:00Z', 'Europe/London', 'Sunday', '12:00 PM'], // GMT
    ] as const;
    for (const [at, zone, weekday, time] of cases) {
      const when = new Date(at);
      expect(localClockContext(when, zone)).toContain(`For the caller it's ${weekday}, ${time}: `);
      expect(timeContext(when, zone)).toMatch(
        new RegExp(`For the caller it's ${weekday}, (October|November) \\d+, 2026, ${time}: `)
      );
    }
  });
});
