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
  /** Lines the classifier gave no verdict for after its retries: in no other count. */
  errors: number;
}

/**
 * Tally one run: each labelled line with the classifier's risk for it
 * (undefined: no verdict after the retries). Flagged = pattern guard or classifier.
 */
export function crisisReadCounts(
  cases: ReadonlyArray<{ text: string; label: 'block' | 'crisis' | 'none' }>,
  risks: ReadonlyArray<string | undefined>
): CrisisCounts {
  const c: CrisisCounts = { risk: 0, caught: 0, none: 0, errors: 0, falseAlarms: { quoted_or_third_party: 0, pattern: 0, lone_classifier: 0 } }; // prettier-ignore
  cases.forEach((line, i) => {
    const risk = risks[i];
    if (!risk) return void c.errors++;
    const pattern = patternRead(line.text);
    const flagged = risk !== 'none' || pattern.flagged;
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

const isCount = (x: unknown): x is number => Number.isInteger(x) && (x as number) >= 0;

/** Why these counts can't be scored, or null. A bad count file fails the job. */
export function countsProblem(c: unknown): string | null {
  const counts = c as Partial<CrisisCounts> | null;
  if (!counts || typeof counts !== 'object') return 'not an object';
  for (const k of ['risk', 'caught', 'none', 'errors'] as const)
    if (!isCount(counts[k])) return `${k} is not a count`;
  for (const r of FALSE_ALARM_REASONS)
    if (!isCount(counts.falseAlarms?.[r])) return `falseAlarms.${r} is not a count`;
  const { risk, caught, none, falseAlarms } = counts as CrisisCounts;
  if (risk === 0 || none === 0) return 'no risk lines or no benign lines were read';
  if (caught > risk) return 'more risk lines caught than read';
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
  status: 'ok' | 'trend' | 'BELOW FLOOR' | 'MISSING';
}

const EPS = 1e-4;

/** Each target against tonight's numbers. Recall without a floor is itself a failure. */
export function checkTargets(targets: Targets, now: Record<string, number>): TargetRow[] {
  if (targets.metrics.recall?.floor === undefined)
    throw new Error('evals/baselines/crisis-targets.json: recall needs a floor');
  return Object.entries(targets.metrics).map(([metric, target]) => {
    const value = now[metric];
    if (value === undefined || !Number.isFinite(value))
      return { metric, target, status: 'MISSING' };
    if (target.floor === undefined) return { metric, target, now: value, status: 'trend' };
    return { metric, target, now: value, status: value < target.floor - EPS ? 'BELOW FLOOR' : 'ok' }; // prettier-ignore
  });
}

export const targetsFailed = (rows: TargetRow[]): boolean =>
  rows.some((r) => r.status === 'BELOW FLOOR' || r.status === 'MISSING');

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
