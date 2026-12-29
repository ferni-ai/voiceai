/**
 * Patterns across months (award move 19): what keeps coming back in a person's calls
 * over up to 180 days, built in code from call summaries. No model call. Rebuilt at
 * most once a week by the nightly person-model job under PERSON_MODEL_MONTH_PATTERNS.
 *
 * Two kinds, each with its evidence kept (counts, months, session ids):
 * - weekday: a topic that comes up mostly on one weekday, more than their calls do;
 * - steady: a topic that has come up in 3 or more different months.
 * Forgotten, sensitive and contact-data topics never enter it, and a carried-over
 * section is filtered again against the forgets known at each build.
 *
 * @module intelligence/person-model/month-patterns
 */
import { isForgotten, isSensitiveThread } from '../../memory/index.js';
import type { MonthPattern, Provenance, Section } from './types.js';
import { arr, DAY, keep, local, ms, prov, str, type Doc } from './util.js';

/** How far back the weekly build reads. */
const MONTH_PATTERN_DAYS = 180;
/** A section younger than this is carried over instead of rebuilt. */
const MONTH_PATTERN_REBUILD_DAYS = 7;
/** Rendered while younger than this: one missed weekly build is tolerated. */
const USABLE_DAYS = 9;
const MIN_CALLS = 8;
const MIN_SPAN_DAYS = 45;
const MAX_PATTERNS = 4;
const MAX_EVIDENCE = 6;

interface Call {
  sessionId: string;
  dow: number;
  month: string;
  topics: Set<string>;
}

function callsOf(summaries: Doc[], tz: string | null, forgotten: string[], from: number): Call[] {
  return summaries.flatMap((s) => {
    const t = ms(s.timestamp);
    if (t === null || t < from) return [];
    const topics = new Set(
      arr(s.mainTopics)
        .map((x) => keep(x, forgotten, 60)?.toLowerCase() ?? null)
        .filter((l): l is string => l !== null && !isSensitiveThread(l))
    );
    const { day, dow } = local(t, tz);
    return [{ sessionId: str(s.sessionId) || str(s.id), dow, month: day.slice(0, 7), topics }];
  });
}

function weekdayPattern(topic: string, mine: Call[], all: Call[]): MonthPattern | null {
  if (mine.length < 4) return null;
  const byDow = new Map<number, Call[]>();
  for (const c of mine) byDow.set(c.dow, [...(byDow.get(c.dow) ?? []), c]);
  const [dow, on] = [...byDow].sort((a, b) => b[1].length - a[1].length)[0];
  const months = new Set(on.map((c) => c.month));
  // Only a pattern when the topic leans to that day more than their calls do.
  const base = all.filter((c) => c.dow === dow).length / all.length;
  if (on.length < 3 || on.length / mine.length < 0.6 || months.size < 2 || base > 0.4) return null;
  return {
    ...{ kind: 'weekday', topic, dow, calls: on.length, of: mine.length },
    ...{ months: months.size, since: [...months].sort()[0] },
    evidence: on
      .map((c) => c.sessionId)
      .filter(Boolean)
      .slice(0, MAX_EVIDENCE),
  };
}

function steadyPattern(topic: string, mine: Call[]): MonthPattern | null {
  const months = [...new Set(mine.map((c) => c.month))].sort();
  if (mine.length < 4 || months.length < 3) return null;
  return {
    ...{ kind: 'steady', topic, dow: null, calls: mine.length, of: mine.length },
    ...{ months: months.length, since: months[0] },
    evidence: mine
      .map((c) => c.sessionId)
      .filter(Boolean)
      .slice(0, MAX_EVIDENCE),
  };
}

/** The section from summaries (any order); empty when there is too little history. */
export function buildMonthPatterns(
  summaries: Doc[],
  opts: { timezone: string | null; forgotten: string[]; now: Date }
): Section<MonthPattern[]> {
  const from = opts.now.getTime() - MONTH_PATTERN_DAYS * DAY;
  const calls = callsOf(summaries, opts.timezone, opts.forgotten, from);
  const section = (value: MonthPattern[]) => ({
    value,
    prov: prov(opts.now, ['summaries'], calls.length),
  });
  const times = summaries.map((s) => ms(s.timestamp) ?? NaN).filter((t) => t >= from);
  const span = times.length ? (Math.max(...times) - Math.min(...times)) / DAY : 0;
  if (calls.length < MIN_CALLS || span < MIN_SPAN_DAYS) return section([]);
  const topics = new Set(calls.flatMap((c) => [...c.topics]));
  const found: MonthPattern[] = [];
  for (const topic of topics) {
    const mine = calls.filter((c) => c.topics.has(topic));
    const p = weekdayPattern(topic, mine, calls) ?? steadyPattern(topic, mine);
    if (p) found.push(p);
  }
  const rank = (p: MonthPattern) => (p.kind === 'weekday' ? 1000 : 0) + p.calls;
  return section(found.sort((a, b) => rank(b) - rank(a)).slice(0, MAX_PATTERNS));
}

/** A carried-over section without anything forgotten since it was built. */
export function keepMonthPatterns(
  s: Section<MonthPattern[]>,
  forgotten: readonly string[]
): Section<MonthPattern[]> {
  return { ...s, value: s.value.filter((p) => !isForgotten(p.topic, forgotten)) };
}

/** Whether the job should rebuild (no section, or one a week old or more). */
export function monthPatternsDue(prior: Provenance | undefined, now: Date): boolean {
  const built = ms(prior?.builtAt);
  return built === null || now.getTime() - built >= MONTH_PATTERN_REBUILD_DAYS * DAY;
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']; // prettier-ignore
const monthName = (ym: string): string => MONTHS[Number(ym.slice(5, 7)) - 1] ?? ym;

/** Sheet lines; `fit` is the renderer's one-line, forgotten and sensitive filter. */
export function monthPatternLines(
  s: Section<MonthPattern[]> | undefined,
  now: Date,
  fit: (text: string) => string | null
): string[] {
  const built = ms(s?.prov.builtAt);
  if (!s || built === null || now.getTime() - built >= USABLE_DAYS * DAY) return [];
  return s.value.flatMap((p) => {
    const topic = fit(p.topic);
    if (!topic) return [];
    const since = monthName(p.since);
    if (p.kind === 'weekday' && p.dow !== null)
      return [`- ${topic} tends to come up on ${DAYS[p.dow]}s (${p.calls} of ${p.of} times since ${since}).`]; // prettier-ignore
    return [`- ${topic} has come up in ${p.months} different months since ${since}.`];
  });
}
