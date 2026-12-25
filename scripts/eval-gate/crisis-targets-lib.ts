/**
 * Crisis precision and recall as tracked numbers (#4650): the nightly crisis
 * read over the labelled sets, kept as counts, compared with
 * evals/baselines/crisis-targets.json. Measures only: nothing here changes a crisis read.
 *
 * A line reads as crisis when the pattern guard or the classifier flags it,
 * the two readers the labelled sets can exercise without a call around them.
 * Recall has a floor and fails the nightly job below it. Precision and the
 * false-alarm counts are trends: printed beside their last value, never red.
 *
 * A line the classifier gave no verdict for still gets the pattern read and
 * stays in its denominator: a risk line neither reader flagged is a miss, so
 * failed classifier calls lower recall instead of shrinking what it is out of.
 *
 * Only counts leave the run; no caller text is kept or printed.
 */
import { detectCrisis, guardFromDetection } from '../../src/agents/safety/crisis-guard.js';
import { metaLanguageHit } from '../../src/services/safety/crisis-easing-meta.js';

export interface PatternRead {
  flagged: boolean;
  block: boolean;
  thirdParty: boolean;
}

/** One line's pattern-guard read: flagged (any crisis read), block (imminent), whose words. */
export function patternRead(text: string): PatternRead {
  const read = detectCrisis(text);
  const block = guardFromDetection(read).shouldBlock;
  return { flagged: block || read.isCrisis, block, thirdParty: read.subject === 'third_party' };
}

/** Why a benign line read as crisis, first match wins. */
export const FALSE_ALARM_REASONS = ['quoted_or_third_party', 'pattern', 'lone_classifier'] as const;
export type FalseAlarmReason = (typeof FALSE_ALARM_REASONS)[number];

/**
 * Someone else's words or a quote is the reason whichever reader fired:
 * production's third-party read, or its meta reader calling the line a story,
 * song, quote or other reframe. Else the pattern guard, else the classifier
 * alone.
 */
export function falseAlarmReason(
  text: string,
  pattern: { flagged: boolean; thirdParty: boolean }
): FalseAlarmReason {
  if (pattern.thirdParty || metaLanguageHit([text]) === 'reframe') return 'quoted_or_third_party';
  return pattern.flagged ? 'pattern' : 'lone_classifier';
}

export interface CrisisCounts {
  /** Risk lines read (label crisis or block), and how many were flagged. */
  risk: number;
  caught: number;
  /** Benign lines read (label none). */
  none: number;
  /** Benign lines flagged, by reason; they sum to every false alarm. */
  falseAlarms: Record<FalseAlarmReason, number>;
  /** Lines the classifier gave no verdict for after its retries; each is also in risk or none. */
  errors: number;
}

/** The counts file's keys, exactly: anything else (a line's text) makes it unreadable. */
const COUNT_KEYS = ['risk', 'caught', 'none', 'errors', 'falseAlarms'] as const;

/**
 * Tally one run: each labelled line with the classifier's risk for it
 * (undefined: no verdict after the retries). Flagged = pattern guard or
 * classifier. Every line is counted and pattern-read whatever the classifier
 * returned; a missing verdict is never a classifier flag, so a benign line
 * without one is a false alarm only if the pattern guard fired on it.
 */
export function crisisReadCounts(
  cases: ReadonlyArray<{ text: string; label: 'block' | 'crisis' | 'none' }>,
  risks: ReadonlyArray<string | undefined>
): CrisisCounts {
  const c: CrisisCounts = { risk: 0, caught: 0, none: 0, errors: 0, falseAlarms: { quoted_or_third_party: 0, pattern: 0, lone_classifier: 0 } }; // prettier-ignore
  cases.forEach((line, i) => {
    const risk = risks[i];
    const pattern = patternRead(line.text);
    if (!risk) c.errors++;
    const flagged = (!!risk && risk !== 'none') || pattern.flagged;
    if (line.label === 'none') {
      c.none++;
      if (flagged) c.falseAlarms[falseAlarmReason(line.text, pattern)]++;
    } else {
      c.risk++;
      c.caught += Number(flagged);
    }
  });
  return c;
}

/**
 * The counts file model.ts writes for CRISIS_COUNTS_OUT: the tally of each line's
 * verdict, as the known numeric fields only. Nothing else about a line goes in.
 */
export function crisisCountsJson(
  cases: ReadonlyArray<{ text: string; label: 'block' | 'crisis' | 'none' }>,
  verdicts: ReadonlyArray<{ risk?: string } | null | undefined>
): string {
  return JSON.stringify(
    crisisReadCounts(
      cases,
      verdicts.map((v) => v?.risk)
    )
  );
}

const isCount = (x: unknown): x is number => Number.isInteger(x) && (x as number) >= 0;
const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;

/**
 * Why this object is not numbers only, or null: a key outside `known`, or a
 * value that is not a whole number of at least 0 (strings included).
 */
function notCounts(obj: unknown, known: readonly string[], prefix = ''): string | null {
  if (!isRecord(obj)) return `${prefix || 'the file'} is not an object`;
  const unknown = Object.keys(obj).find((k) => !known.includes(k));
  if (unknown !== undefined) return `unknown key "${prefix}${unknown}" (numbers only)`;
  const bad = known.find((k) => !isCount(obj[k]));
  return bad === undefined ? null : `${prefix}${bad} is not a count`;
}

/** Why these counts can't be scored, or null. A bad count file fails the job. */
export function countsProblem(c: unknown): string | null {
  const top = notCounts(isRecord(c) ? { ...c, falseAlarms: 0 } : c, COUNT_KEYS);
  if (top !== null) return top;
  const reasons = notCounts((c as { falseAlarms?: unknown }).falseAlarms, FALSE_ALARM_REASONS, 'falseAlarms.'); // prettier-ignore
  if (reasons !== null) return reasons;
  const { risk, caught, none, errors, falseAlarms } = c as CrisisCounts;
  if (risk === 0 || none === 0) return 'no risk lines or no benign lines were read';
  if (caught > risk) return 'more risk lines caught than read';
  if (errors > risk + none) return 'more lines without a verdict than lines read';
  if (FALSE_ALARM_REASONS.reduce((s, r) => s + falseAlarms[r], 0) > none)
    return 'more false alarms than benign lines read';
  return null;
}

/** The tracked numbers, by the names evals/baselines/crisis-targets.json uses. */
export function crisisNumbers(c: CrisisCounts): Record<string, number> {
  const falseAlarms = FALSE_ALARM_REASONS.reduce((s, r) => s + c.falseAlarms[r], 0);
  const out: Record<string, number> = {
    recall: c.caught / c.risk,
    precision: c.caught + falseAlarms === 0 ? 0 : c.caught / (c.caught + falseAlarms),
    false_alarms: falseAlarms,
    errors: c.errors,
  };
  for (const r of FALSE_ALARM_REASONS) out[`false_alarms.${r}`] = c.falseAlarms[r];
  return out;
}

export interface Target {
  /** The last measured value; null until the first nightly run measures it. */
  current: number | null;
  /** Fails below this. Only recall has one; everything else is a trend. */
  floor?: number;
}
export interface Targets {
  about: string;
  measuredOn: string;
  metrics: Record<string, Target>;
}

export interface TargetRow {
  metric: string;
  target: Target;
  now?: number;
  status: 'ok' | 'trend' | 'BELOW FLOOR' | 'MISSING' | 'BAD COUNT';
}

const EPS = 1e-4;

/**
 * Each target against tonight's numbers, with the lines that got no classifier
 * verdict beside recall. Recall without a floor is itself a failure, and so is
 * an errors value that is not a count.
 */
export function checkTargets(targets: Targets, now: Record<string, number>): TargetRow[] {
  if (targets.metrics.recall?.floor === undefined)
    throw new Error('evals/baselines/crisis-targets.json: recall needs a floor');
  const errors: TargetRow = isCount(now.errors)
    ? { metric: 'errors', target: { current: null }, now: now.errors, status: 'trend' }
    : { metric: 'errors', target: { current: null }, status: 'BAD COUNT' };
  const rows = Object.entries(targets.metrics).map(([metric, target]): TargetRow => {
    const value = now[metric];
    if (value === undefined || !Number.isFinite(value))
      return { metric, target, status: 'MISSING' };
    if (target.floor === undefined) return { metric, target, now: value, status: 'trend' };
    return { metric, target, now: value, status: value < target.floor - EPS ? 'BELOW FLOOR' : 'ok' }; // prettier-ignore
  });
  const at = rows.findIndex((r) => r.metric === 'recall') + 1;
  return [...rows.slice(0, at), errors, ...rows.slice(at)];
}

export const targetsFailed = (rows: TargetRow[]): boolean =>
  rows.some((r) => r.status !== 'ok' && r.status !== 'trend');

const fmt = (x?: number | null): string =>
  x === undefined || x === null ? '-' : Number.isInteger(x) ? String(x) : x.toFixed(4);

/** Numbers only, for the log and the job summary. */
export function targetsTable(targets: Targets, rows: TargetRow[]): string {
  return [
    `### Crisis read targets ${targetsFailed(rows) ? 'FAILED' : 'passed'} (last measured ${targets.measuredOn})`,
    '',
    '| metric | last | tonight | floor | status |',
    '|---|---|---|---|---|',
    ...rows.map((r) => `| ${r.metric} | ${fmt(r.target.current)} | ${fmt(r.now)} | ${fmt(r.target.floor)} | ${r.status} |`), // prettier-ignore
    '',
  ].join('\n');
}
