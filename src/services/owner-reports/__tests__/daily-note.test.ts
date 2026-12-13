import { describe, expect, it } from 'vitest';
import { dailyNoteReport, dailyNoteText, noteDayAt } from '../daily-note.js';
import type { StoredReport } from '../owner-report.js';

function stored(headline: string, extra: Partial<StoredReport> = {}): StoredReport {
  return {
    userId: 'user-1',
    source: 'workflow',
    sourceId: headline,
    headline,
    needsYou: false,
    key: headline,
    at: '2026-12-13T15:00:00.000Z',
    told: 'push',
    ...extra,
  };
}

describe('noteDayAt', () => {
  it('is today in their zone during the 7pm hour', () => {
    // 19:30 in New York (UTC-5 in December)
    const day = noteDayAt(new Date('2026-12-14T00:30:00Z'), 'America/New_York');
    expect(day).toEqual({ date: '2026-12-13', start: new Date('2026-12-13T05:00:00Z') });
  });

  it('is null outside the 7pm hour', () => {
    expect(noteDayAt(new Date('2026-12-13T23:59:00Z'), 'America/New_York')).toBeNull(); // 18:59
    expect(noteDayAt(new Date('2026-12-14T01:00:00Z'), 'America/New_York')).toBeNull(); // 20:00
  });
});

describe('dailyNoteText', () => {
  it('is null on a day with nothing finished, the note itself not counting', () => {
    expect(dailyNoteText([])).toBeNull();
    expect(dailyNoteText([stored('Earlier note.', { source: 'note' })])).toBeNull();
  });

  it('names what finished, what needs them first', () => {
    const text = dailyNoteText([
      stored('Your "Lights" routine ran.'),
      stored('Your "Backup" routine didn\'t finish.', { needsYou: true }),
    ]);
    expect(text).toBe(
      'Here\'s what I did today. Your "Backup" routine didn\'t finish. Your "Lights" routine ran.'
    );
  });

  it('names three and counts the rest', () => {
    const text = dailyNoteText(
      ['A ran.', 'B ran.', 'C ran.', 'D ran.', 'E ran.'].map((h) => stored(h))
    );
    expect(text).toBe("Here's what I did today. A ran. B ran. C ran. And 2 more in the app.");
  });
});

describe('dailyNoteReport', () => {
  it('is one note per local date that never asks for a text', () => {
    const report = dailyNoteReport('user-1', { date: '2026-12-13', start: new Date() }, 'Hi.');
    expect(report).toEqual({
      userId: 'user-1',
      source: 'note',
      sourceId: '2026-12-13',
      headline: 'Hi.',
      needsYou: false,
    });
  });
});
