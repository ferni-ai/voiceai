// The step summary must show every failed check, and no measured numbers for prod.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

import { formatReportSummary } from '../report-summary.mjs';

const report = (env) => ({
  env,
  passed: false,
  infraErrorCode: null,
  failCodes: ['SILENT_OUTPUT', 'TURN1_G2G_SLO_BREACH', 'BARGE_IN_SLO_BREACH'],
  stages: { connectMs: 1561, turn1GlassToGlassMs: 2469, bargeInStopMs: 1176 },
  clarity: { greeting: { rmsDbfs: -41.5, voicedRatio: 0.6 }, turn1: { rmsDbfs: -39.9 } },
  thresholds: { turn1GlassToGlassMs: 2200, bargeInStopMs: 500, minOutputRmsDbfs: -38 },
});

const dir = mkdtempSync(join(tmpdir(), 'canary-summary-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('formatReportSummary', () => {
  it('lists every failed check, not only the first', () => {
    const md = formatReportSummary(report('dev'));
    for (const code of report('dev').failCodes) expect(md).toContain(`\`${code}\``);
  });

  it('shows measured stages and audio per clip against their limits on dev', () => {
    const md = formatReportSummary(report('dev'));
    expect(md).toContain('| Turn 1 reply | 2469 | 2200 |');
    expect(md).toContain('| Stops when interrupted | 1176 | 500 |');
    expect(md).toContain('| Loudness (dBFS, at least) | -41.5 | -39.9 | -38 |');
  });

  it('keeps measured numbers out of a prod summary, which public logs show', () => {
    const md = formatReportSummary(report('prod'));
    expect(md).toContain('`BARGE_IN_SLO_BREACH`');
    expect(md).not.toMatch(/2469|1176|-39\.9|-41\.5/);
  });
});

describe('run-canary step summary', () => {
  it('appends the summary when GITHUB_STEP_SUMMARY is set', () => {
    const summary = join(dir, 'summary.md');
    const env = {
      ...process.env,
      LIVEKIT_URL: '',
      LIVEKIT_API_KEY: '',
      LIVEKIT_API_SECRET: '',
      GITHUB_STEP_SUMMARY: summary,
    };
    try {
      execFileSync(
        process.execPath,
        [
          resolve('scripts/voice-canary/run-canary.mjs'),
          '--env',
          'dev',
          '--out',
          join(dir, 'r.json'),
        ],
        { env, encoding: 'utf8' }
      );
    } catch {
      // A probe with no LiveKit settings exits non-zero; the summary is what this test reads.
    }
    const md = readFileSync(summary, 'utf8');
    expect(md).toContain('## Voice canary (dev)');
    expect(md).toContain('`MISSING_ENV`');
  });
});
