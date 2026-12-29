/** When a repeating reminder comes round next, on the person's wall clock. */
import { describe, expect, it } from 'vitest';
import { nextOccurrence } from '../recurrence.js';

const NY = 'America/New_York';
const at = (iso: string) => new Date(iso);
const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());

describe('nextOccurrence', () => {
  it('weekly: the next Monday at 9 New York time', () => {
    // Wed 2027-01-06 12:00Z -> Mon 2027-01-11 09:00 EST = 14:00Z
    expect(iso(nextOccurrence({ type: 'weekly', dayOfWeek: 1 }, '09:00', NY, at('2027-01-06T12:00:00Z')))).toBe('2027-01-11T14:00:00.000Z'); // prettier-ignore
  });

  it('daily: later today when the time has not passed yet', () => {
    expect(iso(nextOccurrence({ type: 'daily' }, '18:30', NY, at('2027-01-06T12:00:00Z')))).toBe('2027-01-06T23:30:00.000Z'); // prettier-ignore
  });

  it('weekdays: Friday evening rolls to Monday', () => {
    // Fri 2027-01-08 23:00Z (18:00 EST, past 08:00) -> Mon 2027-01-11 08:00 EST
    expect(iso(nextOccurrence({ type: 'weekdays' }, '08:00', NY, at('2027-01-08T23:00:00Z')))).toBe('2027-01-11T13:00:00.000Z'); // prettier-ignore
  });

  it('biweekly from the last occurrence skips a week', () => {
    const last = Date.parse('2027-01-04T14:00:00Z');
    expect(iso(nextOccurrence({ type: 'biweekly', dayOfWeek: 1 }, '09:00', NY, at('2027-01-04T14:01:00Z'), last))).toBe('2027-01-18T14:00:00.000Z'); // prettier-ignore
  });

  it('monthly on the 31st falls on the last day of a 30-day month', () => {
    // From 2027-04-02 -> 2027-04-30 09:00 EDT = 13:00Z
    expect(iso(nextOccurrence({ type: 'monthly', dayOfMonth: 31 }, '09:00', NY, at('2027-04-02T12:00:00Z')))).toBe('2027-04-30T13:00:00.000Z'); // prettier-ignore
  });

  it('keeps the wall time across a daylight-saving change', () => {
    // US DST starts 2027-03-14: Mon 2027-03-15 09:00 EDT = 13:00Z
    expect(iso(nextOccurrence({ type: 'weekly', dayOfWeek: 1 }, '09:00', NY, at('2027-03-09T12:00:00Z')))).toBe('2027-03-15T13:00:00.000Z'); // prettier-ignore
  });

  it('an empty custom list never comes round', () => {
    expect(
      nextOccurrence({ type: 'custom', days: [] }, '09:00', NY, at('2027-01-06T12:00:00Z'))
    ).toBeNull();
  });
});
