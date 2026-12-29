import { describe, expect, it } from 'vitest';
import { isPlannedOn } from '../habit-schedule.js';

const created = new Date(2025, 0, 6); // a Monday
const monday = new Date(2025, 0, 20);
const saturday = new Date(2025, 0, 25);

describe('isPlannedOn', () => {
  it('reads each frequency', () => {
    expect(isPlannedOn({ frequency: 'daily', createdAt: created }, saturday)).toBe(true);
    expect(isPlannedOn({ frequency: 'weekdays', createdAt: created }, saturday)).toBe(false);
    expect(isPlannedOn({ frequency: 'weekends', createdAt: created }, saturday)).toBe(true);
    expect(isPlannedOn({ frequency: 'weekly', createdAt: created }, monday)).toBe(true);
    expect(isPlannedOn({ frequency: 'weekly', createdAt: created }, saturday)).toBe(false);
    expect(
      isPlannedOn({ frequency: 'custom', customDays: [6], createdAt: created }, saturday)
    ).toBe(true);
    expect(isPlannedOn({ frequency: 'custom', createdAt: created }, saturday)).toBe(false);
  });
});
