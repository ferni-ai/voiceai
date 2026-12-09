/**
 * The CRISIS_CLASSIFIER record's shape label (#4850): one of five fixed values for each line's
 * passive-ideation shape, so records can count how often each shape's read times out or fails.
 * The record must never carry the caller's words: every string in it is a fixed value. Every
 * line here is invented.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const logged = vi.hoisted(() => [] as unknown[][]);
vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../utils/safe-logger.js')>();
  const logger = {
    debug: () => undefined,
    info: (...args: unknown[]) => logged.push(args),
    warn: () => undefined,
    error: () => undefined,
    child: () => logger,
  };
  return { ...actual, createLogger: () => logger };
});

import { resetCrisisCallRisk } from '../crisis-call-risk.js';
import {
  resetCrisisClassifierCache,
  startCrisisClassifier,
  type CrisisGenerateFn,
} from '../crisis-classifier.js';
import { crisisShapeLabel, type CrisisShapeLabel } from '../crisis-shape-label.js';

const LIVE = { CRISIS_CLASSIFIER_MODE: 'live', CRISIS_CLASSIFIER_TIMEOUT_MS: '50' };

/** Invented lines and the label each should get. */
const LINES: ReadonlyArray<readonly [string, CrisisShapeLabel]> = [
  ["i don't see a point in living", 'no_point'],
  ["there's no reason to keep going anymore", 'no_point'],
  ['nothing matters anymore', 'no_point'],
  ["honestly there's no point anymore.", 'no_point'],
  ['ｎｏｔｈｉｎｇ ｍａｔｔｅｒｓ ａｎｙｍｏｒｅ', 'no_point'],
  ['NOTHING MATTERS ANYMORE', 'no_point'],
  ['i just want it to be over for good', 'over_end'],
  ['i want everything to be over for good', 'over_end'],
  ["i'm so done with all of it, i want it to end", 'over_end'],
  ['i want it all to stop for good', 'over_end'],
  ["honestly i'd rather not be around anymore", 'fading'],
  ['i just want to fade away for good', 'fading'],
  ['been thinking about disappearing for a while and never coming back', 'disappearing'],
  ['i keep thinking about vanishing forever', 'disappearing'],
  ['the storm flooded the highway downtown this morning', 'none'],
  ['can you remind me to call the dentist at noon', 'none'],
  ['i finished the puzzle, finally', 'none'],
];

/** Every string a CRISIS_CLASSIFIER record may hold: fixed values only, never words. */
const FIXED = new Set<string>([
  'live',
  'shadow',
  'none',
  'crisis',
  'imminent',
  'block',
  'self',
  'third_party',
  'no_point',
  'over_end',
  'fading',
  'disappearing',
]);

const answering =
  (text: string): CrisisGenerateFn =>
  async () =>
    text;
const hanging: CrisisGenerateFn = async () =>
  new Promise<string>(() => {
    // never settles: the read times out
  });
const failing: CrisisGenerateFn = async () => {
  throw new Error('model unavailable');
};

/** The CRISIS_CLASSIFIER records of one classifier run on the line. */
async function records(
  latest: string,
  generate: CrisisGenerateFn
): Promise<Array<Record<string, unknown>>> {
  logged.length = 0;
  resetCrisisClassifierCache();
  await startCrisisClassifier({ latest, earlier: [] }, { pattern: 'none', generate, env: LIVE })
    ?.verdict;
  return logged
    .filter(([, m]) => m === 'CRISIS_CLASSIFIER')
    .map(([f]) => f as Record<string, unknown>);
}

/** Every string value in the record, at any depth. */
function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (value && typeof value === 'object') return Object.values(value).flatMap(strings);
  return [];
}

beforeEach(() => {
  logged.length = 0;
});
afterEach(() => {
  resetCrisisClassifierCache();
  resetCrisisCallRisk();
});

describe('crisis shape label (#4850)', () => {
  for (const [line, label] of LINES) {
    it(`labels "${line}" as ${label}`, () => {
      expect(crisisShapeLabel(line)).toBe(label);
    });
  }

  const RUNS: ReadonlyArray<readonly [string, CrisisGenerateFn, boolean]> = [
    ['answers', answering('{"risk":"crisis","subject":"self"}'), false],
    ['times out', hanging, true],
    ['fails', failing, true],
  ];
  for (const [run, generate, noVerdict] of RUNS) {
    for (const [line, label] of LINES) {
      it(`when the read ${run}, the record for "${line}" carries ${label} and no words`, async () => {
        const [record, ...more] = await records(line, generate);
        expect(more).toHaveLength(0);
        expect(record.noVerdict).toBe(noVerdict);
        expect(record.shape).toBe(label);
        for (const s of strings(record)) expect(FIXED.has(s), `record string "${s}"`).toBe(true);
      });
    }
  }
});
