/**
 * Patterns across months: found only with enough history and real evidence, never from
 * a forgotten or sensitive topic, carried over without what was forgotten since, and
 * rendered only while the weekly section is fresh. Every topic and id here is invented.
 */
import { describe, expect, it } from 'vitest';
import { buildPersonModel } from '../build.js';
import {
  buildMonthPatterns,
  keepMonthPatterns,
  monthPatternLines,
  monthPatternsDue,
} from '../month-patterns.js';
import { renderPersonModel } from '../render.js';
import { DAY, inputs, NOW, summary } from './fixtures.js';

// NOW is Sunday 2026-10-18, 08:00 in New York: 6, 13, 41... days back are Mondays.
const MONDAYS = [6, 13, 41, 69, 97, 125];
const OTHER_DAYS = [2, 3, 4, 10, 18, 25, 30, 45, 60, 80, 100];
const opts = { timezone: 'America/New_York', forgotten: [] as string[], now: NOW };

function history(mondayTopic = 'work deadlines', otherTopic = 'cooking') {
  return [
    ...MONDAYS.map((d) => summary(d, { mainTopics: [mondayTopic] })),
    ...OTHER_DAYS.map((d) => summary(d, { mainTopics: [otherTopic] })),
  ];
}

describe('patterns across months', () => {
  it('finds a weekday topic and a steady one, each with its evidence', () => {
    const { value, prov } = buildMonthPatterns(history(), opts);
    expect(prov).toMatchObject({ builtAt: NOW.toISOString(), sources: ['summaries'], method: 'code', inputDocs: 17 }); // prettier-ignore
    expect(value[0]).toMatchObject({ kind: 'weekday', topic: 'work deadlines', dow: 1, calls: 6, of: 6, since: '2026-06' }); // prettier-ignore
    expect(value[0].evidence).toEqual(['sess-6', 'sess-13', 'sess-41', 'sess-69', 'sess-97', 'sess-125']); // prettier-ignore
    expect(value[1]).toMatchObject({ kind: 'steady', topic: 'cooking', calls: 11, months: 4 });
  });

  it('is no weekday pattern when they call on that day anyway', () => {
    const allMondays = [6, 13, 20, 27, 34, 41, 48, 55, 62, 69].map((d) =>
      summary(d, { mainTopics: d % 2 ? ['work deadlines'] : ['cooking'] })
    );
    const { value } = buildMonthPatterns(allMondays, opts);
    expect(value.some((p) => p.kind === 'weekday')).toBe(false);
  });

  it('says nothing with too few calls or too short a history', () => {
    expect(buildMonthPatterns(history().slice(0, 6), opts).value).toEqual([]);
    const shortSpan = Array.from({ length: 12 }, (_, i) => summary(i * 3, { mainTopics: ['cooking'] })); // prettier-ignore
    expect(buildMonthPatterns(shortSpan, opts).value).toEqual([]);
  });

  it('never keeps a forgotten or sensitive topic', () => {
    const forgot = buildMonthPatterns(history(), { ...opts, forgotten: ['work deadlines'] });
    expect(forgot.value.map((p) => p.topic)).toEqual(['cooking']);
    const sensitive = buildMonthPatterns(history('chemo appointments'), opts);
    expect(sensitive.value.map((p) => p.topic)).toEqual(['cooking']);
  });

  it('a carried section drops what was forgotten since it was built', () => {
    const built = buildMonthPatterns(history(), opts);
    expect(keepMonthPatterns(built, ['cooking']).value.map((p) => p.topic)).toEqual(['work deadlines']); // prettier-ignore
  });

  it('is due when missing or a week old, not before', () => {
    const at = (days: number) => ({ builtAt: new Date(NOW.getTime() - days * DAY).toISOString(), sources: [], method: 'code' as const, inputDocs: 0 }); // prettier-ignore
    expect(monthPatternsDue(undefined, NOW)).toBe(true);
    expect(monthPatternsDue(at(6.9), NOW)).toBe(false);
    expect(monthPatternsDue(at(7), NOW)).toBe(true);
  });

  it('renders on the sheet while fresh, and not once nine days old', () => {
    const model = buildPersonModel(inputs({ summaries: [summary(2)] }), NOW);
    model.monthPatterns = buildMonthPatterns(history(), opts);
    const sheet = renderPersonModel(model, { now: NOW, forgottenTopics: [] });
    expect(sheet).toContain('Over the months');
    expect(sheet).toContain(
      '- work deadlines tends to come up on Mondays (6 of 6 times since June).'
    );
    expect(sheet).toContain('- cooking has come up in 4 different months since July.');
    const later = new Date(NOW.getTime() + 9 * DAY);
    expect(monthPatternLines(model.monthPatterns, later, (t) => t)).toEqual([]);
    expect(renderPersonModel(model, { now: NOW, forgottenTopics: ['cooking'] })).not.toContain('cooking'); // prettier-ignore
  });

  it('an older sheet without the section renders as before', () => {
    const model = buildPersonModel(inputs({ summaries: [summary(2)] }), NOW);
    expect(renderPersonModel(model, { now: NOW, forgottenTopics: [] })).not.toContain('Over the months'); // prettier-ignore
  });
});
