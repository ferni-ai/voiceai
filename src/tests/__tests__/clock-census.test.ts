/**
 * The clock census: production code that answers from the clock in calendar terms is swept across
 * zones and days, and no test of it depends on today's date.
 *
 * On 2026-12-03 main went red for hours with no PR to blame: a season count that was wrong only in
 * early December sat green the rest of the year, because its tests read the real clock (#4647).
 * The readers are found by reading the source (findClockReaders), not kept by hand:
 *   1. every clock reader that takes no arguments is swept (SWEPT) or says why not (NOT_SWEPT);
 *   2. both lists name only readers that still exist, so neither goes stale;
 *   3. a test that calls any clock reader passes the date itself, or fakes the clock in its file
 *      (vi.useFakeTimers or vi.setSystemTime). The tests that did neither when this census landed
 *      are on the baseline, and a call that is fixed must leave it;
 *   4. the baseline holds exactly BASELINE_CEILING calls, so it can't grow: adding a call to the
 *      baseline breaks the count, and fixing one means lowering the ceiling with it.
 *
 * Where it runs: the integration config, like the other censuses here.
 *
 * Limits: it reads text. A reader reached through a re-export, a dynamic import or a method call
 * on an object is not seen, and a file that fakes the clock anywhere counts as faking it for every
 * call. The sealed eval folders are not read.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { findClockReaders, realClockCalls } from '../helpers/clock-readers.js';
import { NOT_SWEPT, SWEPT } from '../helpers/clock-sweep-registry.js';

const ROOT = process.cwd();
const readers = findClockReaders(ROOT);
const byKey = new Map(readers.map((r) => [r.key, r]));
/** Test file -> the readers it calls on the real clock, as when this census landed. */
const BASELINE_FILE = 'src/tests/__tests__/clock-census.baseline.json';
const baseline = JSON.parse(readFileSync(join(ROOT, BASELINE_FILE), 'utf8')) as Record<
  string,
  string[]
>;
/** The calls on the baseline. Only ever lowered: to the new count, when a call is fixed. */
const BASELINE_CEILING = 214;

describe('clock census', () => {
  it('finds the clock readers by reading the source', () => {
    // A floor, so a broken finder can't pass the rows below by finding nothing.
    expect(readers.length).toBeGreaterThan(500);
    expect(
      byKey.get('src/services/superhuman/seasonal-awareness.ts#getCurrentSeason')
    ).toBeDefined();
  });

  it('sweeps every clock reader that takes no arguments, or says why not', () => {
    const unlisted = readers
      .filter((r) => !r.async && r.required === 0)
      .map((r) => r.key)
      .filter((key) => !(key in SWEPT) && !(key in NOT_SWEPT));
    expect(unlisted).toEqual([]);
  });

  it('lists only readers that exist, each once', () => {
    const listed = [...Object.keys(SWEPT), ...Object.keys(NOT_SWEPT)];
    expect(listed.filter((key) => !byKey.has(key))).toEqual([]);
    expect(listed.filter((key) => key in SWEPT && key in NOT_SWEPT)).toEqual([]);
  });

  it('has no test of a clock reader that depends on today, beyond the shrinking baseline', () => {
    const now = realClockCalls(ROOT, readers);
    const diff = (a: Record<string, string[]>, b: Record<string, string[]>) =>
      Object.entries(a).flatMap(([file, keys]) =>
        keys.filter((key) => !b[file]?.includes(key)).map((key) => `${file} -> ${key}`)
      );
    // New: pass the date, or fake the clock in the file. Gone: delete the entry from the baseline.
    expect({ new: diff(now, baseline), gone: diff(baseline, now) }).toEqual({ new: [], gone: [] });
  });

  it('never grows the baseline: it holds exactly its ceiling of calls', () => {
    // More: a new real-clock call was added to the baseline; pass the date or fake the clock
    // instead. Fewer: a call was fixed; lower BASELINE_CEILING to the new count.
    expect(Object.values(baseline).flat().length).toBe(BASELINE_CEILING);
  });
});
