import { describe, expect, it } from 'vitest';
import { main, monthToDateSql, OVER_PACE_EXIT, paceUsd, spendVerdict } from '../spend-guard.mjs';

const jan10 = new Date('2027-01-10T12:00:00Z');

describe('spend guard', () => {
  it('paces the cap by day of month', () => {
    expect(paceUsd(500, jan10)).toBeCloseTo((500 * 10) / 31, 5);
    expect(paceUsd(280, new Date('2027-02-28T01:00:00Z'))).toBeCloseTo(280, 5);
  });

  it('stops a run when the month is over pace and lets it go under pace', () => {
    expect(spendVerdict({ mtdUsd: 200, now: jan10 }).go).toBe(false);
    expect(spendVerdict({ mtdUsd: 100, now: jan10 }).go).toBe(true);
  });

  it('lets an override or a scheduled job through when over pace', () => {
    expect(spendVerdict({ mtdUsd: 900, now: jan10, override: 'prod incident repro' })).toEqual({
      go: true,
      reason: 'override: prod incident repro',
    });
    expect(spendVerdict({ mtdUsd: 900, now: jan10, job: 'nightly_sweep' }).go).toBe(true);
    expect(spendVerdict({ mtdUsd: 900, now: jan10, override: '   ' }).go).toBe(false);
  });

  it('exits 3 over pace, 0 under it, and 0 when the export cannot be read', () => {
    const quiet = console.error;
    console.error = () => {};
    try {
      expect(main({}, jan10, () => 400)).toBe(OVER_PACE_EXIT);
      expect(main({}, jan10, () => 50)).toBe(0);
      expect(main({ EVAL_MONTHLY_CAP_USD: '5000' }, jan10, () => 400)).toBe(0);
      expect(main({ EVAL_DRY_RUN: '1' }, jan10, () => 400)).toBe(0);
      expect(
        main({}, jan10, () => {
          throw new Error('bq: command not found');
        })
      ).toBe(0);
    } finally {
      console.error = quiet;
    }
  });

  it('queries one invoice month and refuses an odd table name', () => {
    const sql = monthToDateSql('p.d.t', jan10);
    expect(sql).toContain("invoice.month = '202701'");
    expect(sql).toContain("DATE(_PARTITIONTIME) >= DATE '2027-01-01'");
    expect(() => monthToDateSql('p.d.t`; DROP', jan10)).toThrow();
  });
});

describe('spend guard queries', () => {
  it('does not read the export for an exempt or overridden run', () => {
    let reads = 0;
    const read = () => {
      reads += 1;
      return 900;
    };
    const quiet = console.error;
    console.error = () => {};
    try {
      expect(main({ GEMINI_BILLING_JOB: 'nightly_sweep' }, jan10, read)).toBe(0);
      expect(main({ EVAL_SPEND_OVERRIDE: 'why' }, jan10, read)).toBe(0);
      expect(reads).toBe(0);
      expect(main({ GEMINI_BILLING_JOB: 'len-gen' }, jan10, read)).toBe(OVER_PACE_EXIT);
      expect(reads).toBe(1);
    } finally {
      console.error = quiet;
    }
  });
});
